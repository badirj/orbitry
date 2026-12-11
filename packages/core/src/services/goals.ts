import { tables } from '@orbitry/db';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { actorRef, canAccessApp, requireScope, type Actor } from '../actor';
import type { CoreContext } from '../context';
import { notFound } from '../errors';
import { newId } from '../ids';
import { addDays, metricsService, today } from './metrics';
import { auditService } from './audit';

export const GOAL_METRICS = {
  revenue: { label: 'Revenue', direction: 'at_least', money: true, parts: ['revenue'] },
  installs: { label: 'Installs', direction: 'at_least', parts: ['installs'] },
  trials_started: { label: 'Trials started', direction: 'at_least', parts: ['trials_started'] },
  new_subscriptions: { label: 'New subscriptions', direction: 'at_least', parts: ['new_subscriptions'] },
  roas: { label: 'ROAS', direction: 'at_least', ratio: true, parts: ['revenue', 'spend'] },
  spend: { label: 'Ad spend budget', direction: 'at_most', money: true, parts: ['spend'] },
  cpi: { label: 'Cost per install', direction: 'at_most', money: true, ratio: true, parts: ['spend', 'ad_installs'] },
} as const satisfies Record<string, { label: string; direction: 'at_least' | 'at_most'; money?: boolean; ratio?: boolean; parts: readonly string[] }>;
export type GoalMetric = keyof typeof GOAL_METRICS;
export type GoalStatus = 'achieved' | 'on_track' | 'at_risk' | 'off_track';

const PACE_DAYS = 7;
const RISK_BAND = 0.1;

const goalInput = z.object({
  metric: z.enum(Object.keys(GOAL_METRICS) as [GoalMetric, ...GoalMetric[]]),
  target: z.coerce.number().positive().max(1e10),
  appId: z.string().nullish(),
});

/** First and last day of the month that contains `date`. */
export function monthOf(date: string) {
  const [y, m] = date.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, '0');
  return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, '0')}`, days: last };
}

/**
 * Where a monthly goal will land. Totals so far plus the last week's daily rate for the days
 * left; ratios (ROAS, CPI) project their numerator and denominator separately.
 */
export function project(input: {
  metric: GoalMetric;
  target: number;
  actual: Record<string, number>; // month to date, per part
  rate: Record<string, number>; // daily rate, per part
  daysLeft: number;
  daysGone: number;
}) {
  const def = GOAL_METRICS[input.metric];
  const parts = def.parts as readonly string[];
  const final = Object.fromEntries(parts.map((p) => [p, (input.actual[p] ?? 0) + (input.rate[p] ?? 0) * input.daysLeft]));
  const value = (src: Record<string, number>): number | null => {
    if (!('ratio' in def)) return src[parts[0]!] ?? 0;
    const den = src[parts[1]!] ?? 0;
    return den > 0 ? (src[parts[0]!] ?? 0) / den : null;
  };
  const actual = value(input.actual);
  const forecast = value(final);
  const t = input.target;
  let status: GoalStatus;
  if (def.direction === 'at_least') {
    if (!('ratio' in def) && (actual ?? 0) >= t) status = 'achieved';
    else if (forecast === null) status = 'at_risk';
    else status = forecast >= t ? 'on_track' : forecast >= t * (1 - RISK_BAND) ? 'at_risk' : 'off_track';
  } else {
    if (!('ratio' in def) && (actual ?? 0) > t) status = 'off_track'; // the budget is already spent
    else if (forecast === null) status = input.daysGone ? 'at_risk' : 'on_track';
    else status = forecast <= t ? 'on_track' : forecast <= t * (1 + RISK_BAND) ? 'at_risk' : 'off_track';
  }
  // What a day must bring (growth goals) or may cost (budgets) from here on.
  const perDay = 'ratio' in def || input.daysLeft === 0 ? null : (t - (actual ?? 0)) / input.daysLeft;
  return { actual, forecast, status, perDay };
}

export function goalsService(ctx: CoreContext) {
  const { db } = ctx;
  const metrics = metricsService(ctx);
  const audit = auditService(ctx);

  /** Every goal of a workspace with its progress this month. */
  async function progress(actor: Actor, opts: { appId?: string } = {}) {
    const g = tables.goals;
    const rows = (await db.select().from(g).where(eq(g.workspaceId, actor.workspaceId))).filter(
      (r) => (!r.appId || canAccessApp(actor, r.appId)) && (!opts.appId || r.appId === opts.appId || r.appId === null),
    );
    if (!rows.length) return [];
    const yesterday = addDays(today(), -1);
    const month = monthOf(today());
    const daysGone = Math.max(0, Math.round((Date.parse(yesterday) - Date.parse(month.from)) / 86_400_000) + 1);
    const daysLeft = month.days - daysGone;
    const paceFrom = addDays(yesterday, -(PACE_DAYS - 1));
    const from = paceFrom < month.from ? paceFrom : month.from;
    const parts = [...new Set(rows.flatMap((r) => GOAL_METRICS[r.metric as GoalMetric].parts))];
    const series = await metrics.query(actor, { metrics: parts, from, to: yesterday, groupBy: ['date', 'app'] });
    const apps = await db.select({ id: tables.apps.id, name: tables.apps.name, iconUrl: tables.apps.iconUrl }).from(tables.apps).where(eq(tables.apps.workspaceId, actor.workspaceId));

    return rows.map((r) => {
      const metric = r.metric as GoalMetric;
      const def = GOAL_METRICS[metric];
      const mine = series.filter((s) => !r.appId || s.appId === r.appId);
      const sum = (p: string, a: string, b: string) => mine.filter((s) => s.date! >= a && s.date! <= b).reduce((n, s) => n + (s.metrics[p] ?? 0), 0);
      const actual = Object.fromEntries(def.parts.map((p) => [p, daysGone ? sum(p, month.from, yesterday) : 0]));
      const rate = Object.fromEntries(def.parts.map((p) => [p, sum(p, paceFrom, yesterday) / PACE_DAYS]));
      const res = project({ metric, target: r.target, actual, rate, daysLeft, daysGone });
      // Cumulative line for sums, running ratio for ROAS / CPI.
      const daily: (number | null)[] = [];
      const run: Record<string, number> = {};
      for (let i = 0; i < daysGone; i++) {
        const d = addDays(month.from, i);
        for (const p of def.parts) run[p] = (run[p] ?? 0) + sum(p, d, d);
        daily.push('ratio' in def ? ((run[def.parts[1]] ?? 0) > 0 ? (run[def.parts[0]] ?? 0) / run[def.parts[1]]! : null) : run[def.parts[0]]!);
      }
      const app = apps.find((a) => a.id === r.appId);
      return {
        id: r.id,
        appId: r.appId,
        app: app ?? null,
        metric,
        label: def.label,
        direction: def.direction,
        money: 'money' in def,
        ratio: 'ratio' in def,
        target: r.target,
        month: month.from.slice(0, 7),
        daysGone,
        daysInMonth: month.days,
        ...res,
        daily,
      };
    });
  }

  return {
    progress,

    async list(actor: Actor, opts: { appId?: string } = {}) {
      requireScope(actor, 'metrics:read');
      return progress(actor, opts);
    },

    /** Create a goal, or change the target of the one that exists for this app and metric. */
    async set(actor: Actor, raw: unknown) {
      requireScope(actor, 'apps:write');
      const input = goalInput.parse(raw);
      const appId = input.appId ?? null;
      if (appId) {
        const [app] = await db.select({ id: tables.apps.id }).from(tables.apps).where(and(eq(tables.apps.id, appId), eq(tables.apps.workspaceId, actor.workspaceId)));
        if (!app || !canAccessApp(actor, appId)) throw notFound('App');
      }
      const g = tables.goals;
      const [existing] = await db
        .select()
        .from(g)
        .where(and(eq(g.workspaceId, actor.workspaceId), eq(g.metric, input.metric), appId ? eq(g.appId, appId) : isNull(g.appId)));
      const direction = GOAL_METRICS[input.metric].direction;
      const [row] = existing
        ? await db.update(g).set({ target: input.target }).where(eq(g.id, existing.id)).returning()
        : await db
            .insert(g)
            .values({ id: newId('gol'), workspaceId: actor.workspaceId, appId, metric: input.metric, target: input.target, direction, createdBy: actorRef(actor).actorId })
            .returning();
      await audit.record(actor, existing ? 'goal.updated' : 'goal.created', { type: 'goal', id: row!.id }, { metric: input.metric, target: input.target, appId });
      return (await progress(actor)).find((p) => p.id === row!.id)!;
    },

    async remove(actor: Actor, id: string) {
      requireScope(actor, 'apps:write');
      const [row] = await db
        .delete(tables.goals)
        .where(and(eq(tables.goals.id, id), eq(tables.goals.workspaceId, actor.workspaceId)))
        .returning();
      if (!row) throw notFound('Goal');
      await audit.record(actor, 'goal.deleted', { type: 'goal', id }, { metric: row.metric });
    },
  };
}
