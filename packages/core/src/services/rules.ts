import { tables } from '@orbitry/db';
import { and, eq, or, isNull, lt } from 'drizzle-orm';
import { z } from 'zod';
import { actorRef, canAccessApp, requireScope, type Actor } from '../actor';
import type { CoreContext } from '../context';
import { notFound } from '../errors';
import { newId } from '../ids';
import { actionsService } from './actions';
import { auditService } from './audit';
import { campaignsService } from './campaigns';
import { notifyService } from './notify';

export const RULE_METRICS = ['spend', 'ad_installs', 'clicks', 'impressions', 'cpi', 'ctr', 'cpm'] as const;

export const conditionSchema = z.object({
  metric: z.enum(RULE_METRICS),
  op: z.enum(['gt', 'gte', 'lt', 'lte']),
  value: z.number(),
  windowDays: z.number().int().min(1).max(30).default(3),
  /** Ignore campaigns that spent less than this in the window (too little data). */
  minSpendUsd: z.number().min(0).default(0),
  provider: z.string().optional(),
});

export const ruleActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('pause') }),
  z.object({ type: z.literal('change_budget'), pct: z.number().min(-90).max(100) }),
  z.object({ type: z.literal('notify') }),
]);

export const ruleInput = z.object({
  name: z.string().trim().min(1).max(100),
  appId: z.string().nullish(),
  condition: conditionSchema,
  action: ruleActionSchema,
  cooldownHours: z.number().min(1).max(24 * 30).default(24),
  enabled: z.boolean().default(true),
});

type RuleRow = typeof tables.rules.$inferSelect;
type Perf = { spend: number; impressions: number; clicks: number; installs: number; cpi: number | null; ctr: number | null; cpm: number | null };

export function metricValue(perf: Perf, metric: (typeof RULE_METRICS)[number]): number | null {
  return metric === 'ad_installs' ? perf.installs : perf[metric];
}

export function matches(cond: z.infer<typeof conditionSchema>, perf: Perf): boolean {
  if (perf.spend < cond.minSpendUsd) return false;
  // CPI with zero installs is "infinite": spending without installs should trip a CPI > x rule.
  const v = cond.metric === 'cpi' && perf.installs === 0 && perf.spend > 0 ? Number.POSITIVE_INFINITY : metricValue(perf, cond.metric);
  if (v === null) return false;
  switch (cond.op) {
    case 'gt':
      return v > cond.value;
    case 'gte':
      return v >= cond.value;
    case 'lt':
      return v < cond.value;
    case 'lte':
      return v <= cond.value;
  }
}

export function rulesService(ctx: CoreContext) {
  const { db } = ctx;
  const r = tables.rules;
  const audit = auditService(ctx);
  const campaigns = campaignsService(ctx);
  const actions = actionsService(ctx);
  const notify = notifyService(ctx);

  async function getRow(actor: Actor, id: string) {
    const [row] = await db.select().from(r).where(and(eq(r.id, id), eq(r.workspaceId, actor.workspaceId)));
    if (!row || (row.appId && !canAccessApp(actor, row.appId))) throw notFound('Rule');
    return row;
  }

  function present(row: RuleRow) {
    return { ...row, enabled: row.enabled === 'on' };
  }

  /** Find matching campaigns for one rule. With `apply`, act on them (respecting cooldowns). */
  async function evaluate(row: RuleRow, apply: boolean) {
    const cond = conditionSchema.parse(row.condition);
    const action = ruleActionSchema.parse(row.action);
    const system: Actor = { type: 'system', workspaceId: row.workspaceId };
    const { data } = await campaigns.list(system, {
      appId: row.appId ?? undefined,
      provider: cond.provider,
      status: ['active'],
      days: cond.windowDays,
    });
    const hits = data.filter((c) => matches(cond, c.performance));
    const results: { campaignId: string; name: string; value: number | null; outcome: string }[] = [];
    const state = { ...row.state };
    const now = Date.now();
    for (const c of hits) {
      const value = metricValue(c.performance, cond.metric);
      const last = state[c.id] ? Date.parse(state[c.id]!) : 0;
      if (now - last < row.cooldownHours * 3_600_000) {
        results.push({ campaignId: c.id, name: c.name, value, outcome: 'cooldown' });
        continue;
      }
      if (!apply) {
        results.push({ campaignId: c.id, name: c.name, value, outcome: 'would_trigger' });
        continue;
      }
      const why = `Rule "${row.name}": ${cond.metric} ${cond.op} ${cond.value} over ${cond.windowDays}d (actual ${value === null ? 'n/a' : Number.isFinite(value) ? value.toFixed(2) : 'no installs'})`;
      let outcome = 'notified';
      try {
        if (action.type === 'notify') {
          await notify.send(row.workspaceId, `Orbitry: ${why}: campaign "${c.name}"`);
        } else if (action.type === 'pause') {
          const res = await actions.propose(system, { kind: 'campaign.pause', params: { campaignId: c.id }, reason: why });
          outcome = String((res as { status?: string }).status);
        } else {
          if (c.dailyBudget === null) {
            outcome = 'skipped_no_budget';
          } else {
            const next = Math.max(1, Math.round(c.dailyBudget * (1 + action.pct / 100) * 100) / 100);
            const res = await actions.propose(system, {
              kind: 'campaign.set_budget',
              params: { campaignId: c.id, dailyBudgetUsd: next },
              reason: why,
            });
            outcome = String((res as { status?: string }).status);
          }
        }
      } catch (err) {
        outcome = `error: ${(err as Error).message}`;
      }
      state[c.id] = new Date(now).toISOString();
      results.push({ campaignId: c.id, name: c.name, value, outcome });
      await audit.record(system, 'rule.triggered', { type: 'rule', id: row.id }, { campaignId: c.id, outcome });
    }
    if (apply) await db.update(r).set({ state, lastEvaluatedAt: new Date() }).where(eq(r.id, row.id));
    return { ruleId: row.id, evaluated: data.length, results };
  }

  return {
    async list(actor: Actor) {
      requireScope(actor, 'campaigns:read');
      const rows = await db.select().from(r).where(eq(r.workspaceId, actor.workspaceId)).orderBy(r.createdAt);
      return rows.filter((x) => !x.appId || canAccessApp(actor, x.appId)).map(present);
    },

    async create(actor: Actor, raw: unknown) {
      requireScope(actor, 'campaigns:write');
      const input = ruleInput.parse(raw);
      if (input.appId && !canAccessApp(actor, input.appId)) throw notFound('App');
      if (input.appId) {
        const [app] = await db.select({ id: tables.apps.id }).from(tables.apps).where(and(eq(tables.apps.id, input.appId), eq(tables.apps.workspaceId, actor.workspaceId)));
        if (!app) throw notFound('App');
      }
      const [row] = await db
        .insert(r)
        .values({
          id: newId('rul'),
          workspaceId: actor.workspaceId,
          appId: input.appId ?? null,
          name: input.name,
          enabled: input.enabled ? 'on' : 'off',
          condition: input.condition,
          action: input.action,
          cooldownHours: input.cooldownHours,
          createdBy: actorRef(actor).actorId,
        })
        .returning();
      await audit.record(actor, 'rule.created', { type: 'rule', id: row!.id }, { name: input.name, condition: input.condition, action: input.action });
      return present(row!);
    },

    async update(actor: Actor, id: string, raw: unknown) {
      requireScope(actor, 'campaigns:write');
      await getRow(actor, id);
      const patch = ruleInput.partial().parse(raw);
      const set: Partial<RuleRow> = {};
      if (patch.name !== undefined) set.name = patch.name;
      if (patch.condition !== undefined) set.condition = patch.condition;
      if (patch.action !== undefined) set.action = patch.action;
      if (patch.cooldownHours !== undefined) set.cooldownHours = patch.cooldownHours;
      if (patch.enabled !== undefined) set.enabled = patch.enabled ? 'on' : 'off';
      const [row] = await db.update(r).set(set).where(eq(r.id, id)).returning();
      await audit.record(actor, 'rule.updated', { type: 'rule', id }, patch as Record<string, unknown>);
      return present(row!);
    },

    async remove(actor: Actor, id: string) {
      requireScope(actor, 'campaigns:write');
      await getRow(actor, id);
      await db.delete(r).where(eq(r.id, id));
      await audit.record(actor, 'rule.deleted', { type: 'rule', id });
    },

    /** Preview which campaigns a rule would hit right now, without acting. */
    async preview(actor: Actor, id: string) {
      requireScope(actor, 'campaigns:read');
      return evaluate(await getRow(actor, id), false);
    },

    /** Scheduler: evaluate enabled rules not evaluated in the last `everyMinutes`. */
    async runDue(everyMinutes = 60) {
      const cutoff = new Date(Date.now() - everyMinutes * 60_000);
      const due = await db
        .select()
        .from(r)
        .where(and(eq(r.enabled, 'on'), or(isNull(r.lastEvaluatedAt), lt(r.lastEvaluatedAt, cutoff))));
      const out = [];
      for (const row of due) {
        try {
          out.push(await evaluate(row, true));
        } catch (err) {
          ctx.logger.error('rule evaluation failed', { ruleId: row.id, error: (err as Error).message });
        }
      }
      return out;
    },
  };
}
