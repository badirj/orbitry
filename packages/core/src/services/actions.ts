import type { AnyConnector } from '@orbitry/connector-sdk';
import { tables } from '@orbitry/db';
import { and, desc, eq, inArray, lt } from 'drizzle-orm';
import { z } from 'zod';
import { actorRef, canAccessApp, requireScope, requireUser, type Actor, type Scope } from '../actor';
import type { CoreContext } from '../context';
import { AppError, badRequest, conflict, forbidden, notFound } from '../errors';
import { decidePublishing, decideSpendChange, type Decision, type Requester } from '../guardrails';
import { newId } from '../ids';
import { auditService } from './audit';
import { campaignCreateHandlers } from './campaignCreate';
import { contentHandlers } from './content';
import { engagementHandlers } from './engagement';
import { notifyService } from './notify';
import { settingsService } from './settings';

export type ActionRow = typeof tables.actionRequests.$inferSelect;

export interface Prepared {
  appId: string | null;
  connectionId: string | null;
  targetType: string;
  targetId: string;
  params: Record<string, unknown>;
  diff: Record<string, [unknown, unknown]>;
  decision: Decision;
  summary: string;
}

/** One kind of write. Phase 2 adds campaign, review-reply and publishing handlers. */
export interface ActionHandler {
  kind: string;
  scope: Scope;
  prepare(actor: Actor, params: unknown, requester: Requester): Promise<Prepared>;
  execute(row: ActionRow): Promise<unknown>;
  /** Long-running (uploads, platform processing): run after the request returns, status 'executing' meanwhile. */
  background?: boolean;
}

export const proposeInput = z.object({
  kind: z.string().min(1),
  params: z.record(z.string(), z.unknown()).default({}),
  reason: z.string().trim().max(1000).optional(),
  dryRun: z.boolean().default(false),
});

const listInput = z.object({
  status: z.array(z.enum(['pending', 'approved', 'rejected', 'executing', 'executed', 'failed', 'expired', 'canceled'])).optional(),
  limit: z.number().int().min(1).max(200).default(50),
});

/** Decrypt a connection and hand back its connector, for handlers. */
export async function loadConnection(ctx: CoreContext, connectionId: string) {
  const [row] = await ctx.db.select().from(tables.connections).where(eq(tables.connections.id, connectionId));
  if (!row) throw notFound('Connection');
  const connector = ctx.registry.get(row.provider) as AnyConnector | undefined;
  if (!connector) throw badRequest(`Unknown connector ${row.provider}`);
  const stored = ctx.box.decryptJson<Record<string, unknown>>(row.credentialsEnc);
  return {
    row,
    connector,
    actionCtx: {
      credentials: connector.credentialsSchema.parse(stored),
      config: connector.configSchema.parse(row.config),
      fetch: ctx.connectorFetch,
      logger: ctx.logger,
      async saveCredentials(partial: Record<string, unknown>) {
        Object.assign(stored, partial);
        await ctx.db
          .update(tables.connections)
          .set({ credentialsEnc: ctx.box.encryptJson(stored) })
          .where(eq(tables.connections.id, connectionId));
      },
    },
  };
}

function campaignHandlers(ctx: CoreContext): ActionHandler[] {
  const settings = settingsService(ctx);
  const c = tables.campaigns;

  async function campaignOf(actor: Actor, campaignId: string) {
    const [row] = await ctx.db.select().from(c).where(and(eq(c.id, campaignId), eq(c.workspaceId, actor.workspaceId)));
    if (!row || !canAccessApp(actor, row.appId)) throw notFound('Campaign');
    const connector = ctx.registry.get(row.provider);
    return { row, actions: connector?.campaignActions, connectorName: connector?.name ?? row.provider };
  }

  const status = (kind: 'campaign.pause' | 'campaign.resume'): ActionHandler => ({
    kind,
    scope: 'campaigns:write',
    async prepare(actor, raw, requester) {
      const { campaignId } = z.object({ campaignId: z.string() }).parse(raw);
      const { row, actions, connectorName } = await campaignOf(actor, campaignId);
      if (!actions?.setStatus) throw badRequest(`${connectorName} does not support changing campaign status yet`);
      const next = kind === 'campaign.pause' ? 'paused' : 'active';
      const decision = decideSpendChange(await settings.guardrails(actor.workspaceId), requester, {
        kind,
        currentBudgetUsd: row.dailyBudget,
      });
      if (row.status === next) decision.notes.push(`Campaign is already ${next}`);
      return {
        appId: row.appId,
        connectionId: row.connectionId,
        targetType: 'campaign',
        targetId: row.id,
        params: { campaignId: row.id },
        diff: { status: [row.status, next] },
        decision,
        summary: `${kind === 'campaign.pause' ? 'Pause' : 'Resume'} ${connectorName} campaign "${row.name}"`,
      };
    },
    async execute(req) {
      const [row] = await ctx.db.select().from(c).where(eq(c.id, req.targetId!));
      if (!row) throw notFound('Campaign');
      const { connector, actionCtx } = await loadConnection(ctx, row.connectionId);
      const next = kind === 'campaign.pause' ? 'paused' : 'active';
      await connector.campaignActions!.setStatus!(actionCtx, { campaignId: row.externalId, status: next });
      await ctx.db.update(c).set({ status: next, syncedAt: new Date() }).where(eq(c.id, row.id));
      return { status: next };
    },
  });

  const budget: ActionHandler = {
    kind: 'campaign.set_budget',
    scope: 'campaigns:write',
    async prepare(actor, raw, requester) {
      const p = z.object({ campaignId: z.string(), dailyBudgetUsd: z.number().positive().max(1_000_000) }).parse(raw);
      const { row, actions, connectorName } = await campaignOf(actor, p.campaignId);
      if (!actions?.setDailyBudget) throw badRequest(`${connectorName} does not support changing budgets yet`);
      const next = Math.round(p.dailyBudgetUsd * 100) / 100;
      const decision = decideSpendChange(await settings.guardrails(actor.workspaceId), requester, {
        kind: 'campaign.set_budget',
        currentBudgetUsd: row.dailyBudget,
        newBudgetUsd: next,
      });
      return {
        appId: row.appId,
        connectionId: row.connectionId,
        targetType: 'campaign',
        targetId: row.id,
        params: { campaignId: row.id, dailyBudgetUsd: next },
        diff: { dailyBudgetUsd: [row.dailyBudget, next] },
        decision,
        summary: `Set ${connectorName} campaign "${row.name}" daily budget $${row.dailyBudget ?? '?'} → $${next}`,
      };
    },
    async execute(req) {
      const [row] = await ctx.db.select().from(c).where(eq(c.id, req.targetId!));
      if (!row) throw notFound('Campaign');
      const { connector, actionCtx } = await loadConnection(ctx, row.connectionId);
      const res = await connector.campaignActions!.setDailyBudget!(actionCtx, {
        campaignId: row.externalId,
        dailyBudgetUsd: Number(req.params.dailyBudgetUsd),
      });
      await ctx.db.update(c).set({ dailyBudget: res.dailyBudgetUsd, syncedAt: new Date() }).where(eq(c.id, row.id));
      return res;
    },
  };

  /** Pause or resume one ad. Same guardrails as campaigns: pausing lowers spend, resuming may need approval. */
  const adStatus = (kind: 'ad.pause' | 'ad.resume'): ActionHandler => ({
    kind,
    scope: 'campaigns:write',
    async prepare(actor, raw, requester) {
      const p = z.object({ campaignId: z.string(), adId: z.string().min(1).max(100), adName: z.string().max(300).optional() }).parse(raw);
      const { row, actions, connectorName } = await campaignOf(actor, p.campaignId);
      if (!actions?.setAdStatus) throw badRequest(`${connectorName} does not support changing ad status yet`);
      const next = kind === 'ad.pause' ? 'paused' : 'active';
      const decision = decideSpendChange(await settings.guardrails(actor.workspaceId), requester, {
        kind: kind === 'ad.pause' ? 'campaign.pause' : 'campaign.resume',
        currentBudgetUsd: row.dailyBudget,
      });
      return {
        appId: row.appId,
        connectionId: row.connectionId,
        targetType: 'ad',
        targetId: row.id,
        params: { campaignId: row.id, adId: p.adId },
        diff: { status: [kind === 'ad.pause' ? 'active' : 'paused', next] },
        decision,
        summary: `${kind === 'ad.pause' ? 'Pause' : 'Resume'} ad "${p.adName ?? p.adId}" in ${connectorName} campaign "${row.name}"`,
      };
    },
    async execute(req) {
      const { adId } = req.params as { adId: string };
      const { connector, actionCtx } = await loadConnection(ctx, req.connectionId!);
      await connector.campaignActions!.setAdStatus!(actionCtx, { adId, status: kind === 'ad.pause' ? 'paused' : 'active' });
      return { adId, status: kind === 'ad.pause' ? 'paused' : 'active' };
    },
  });

  return [status('campaign.pause'), status('campaign.resume'), budget, adStatus('ad.pause'), adStatus('ad.resume')];
}

function reviewHandlers(ctx: CoreContext): ActionHandler[] {
  const settings = settingsService(ctx);
  const r = tables.reviews;
  return [
    {
      kind: 'review.reply',
      scope: 'reviews:write',
      async prepare(actor, raw, requester) {
        const p = z.object({ reviewId: z.string(), text: z.string().trim().min(1) }).parse(raw);
        const [row] = await ctx.db.select().from(r).where(and(eq(r.id, p.reviewId), eq(r.workspaceId, actor.workspaceId)));
        if (!row || !canAccessApp(actor, row.appId)) throw notFound('Review');
        const connector = ctx.registry.get(row.provider);
        const actions = connector?.reviewActions;
        if (!actions) throw badRequest(`${connector?.name ?? row.provider} does not support review replies`);
        if (p.text.length > actions.maxReplyLength) {
          throw badRequest(`${connector!.name} replies are limited to ${actions.maxReplyLength} characters (got ${p.text.length})`);
        }
        const decision = decidePublishing(await settings.guardrails(actor.workspaceId), requester);
        if (row.replyBody) decision.notes.push('Replaces the existing reply');
        return {
          appId: row.appId,
          connectionId: row.connectionId,
          targetType: 'review',
          targetId: row.id,
          params: { reviewId: row.id, text: p.text },
          diff: { reply: [row.replyBody, p.text] },
          decision,
          summary: `Reply to ${row.rating}-star ${connector!.name} review "${(row.title || row.body).slice(0, 60)}"`,
        };
      },
      async execute(req) {
        const [row] = await ctx.db.select().from(r).where(eq(r.id, req.targetId!));
        if (!row) throw notFound('Review');
        const { connector, actionCtx } = await loadConnection(ctx, row.connectionId);
        const text = String(req.params.text);
        await connector.reviewActions!.reply(actionCtx, { reviewId: row.externalId, text });
        await ctx.db.update(r).set({ replyBody: text, repliedAt: new Date() }).where(eq(r.id, row.id));
        return { replied: true };
      },
    },
  ];
}

/** Background executions per core, so tests and shutdown can wait for them. */
const running = new WeakMap<CoreContext, Set<Promise<unknown>>>();

export function actionsService(ctx: CoreContext, extraHandlers: ActionHandler[] = []) {
  extraHandlers = [...contentHandlers(ctx), ...campaignCreateHandlers(ctx), ...engagementHandlers(ctx), ...extraHandlers];
  const { db } = ctx;
  const audit = auditService(ctx);
  const notify = notifyService(ctx);
  const settings = settingsService(ctx);
  const handlers = new Map<string, ActionHandler>();
  for (const h of [...campaignHandlers(ctx), ...reviewHandlers(ctx), ...extraHandlers]) handlers.set(h.kind, h);
  const a = tables.actionRequests;

  function handlerOf(kind: string) {
    const h = handlers.get(kind);
    if (!h) throw badRequest(`Unknown action kind: ${kind}. Known: ${[...handlers.keys()].join(', ')}`);
    return h;
  }

  async function getRow(actor: Actor, id: string) {
    const [row] = await db.select().from(a).where(and(eq(a.id, id), eq(a.workspaceId, actor.workspaceId)));
    if (!row || (row.appId && !canAccessApp(actor, row.appId))) throw notFound('Action request');
    return row;
  }

  /** Run an approved request exactly once (the status flip is the lock). */
  /** Run now, or start in the background for slow handlers and return the 'executing' row. */
  async function dispatch(id: string, kind: string): Promise<ActionRow> {
    if (!handlerOf(kind).background) return run(id);
    const [row] = await db.update(a).set({ status: 'executing' }).where(and(eq(a.id, id), eq(a.status, 'approved'))).returning();
    if (!row) throw conflict('This request is not approved or already ran');
    await db.update(a).set({ status: 'approved' }).where(eq(a.id, id));
    const set = running.get(ctx) ?? new Set();
    running.set(ctx, set);
    const job = run(id).catch((err) => ctx.logger.error('background action failed', { id, error: (err as Error).message }));
    set.add(job);
    void job.finally(() => set.delete(job));
    return { ...row, status: 'executing' };
  }

  async function run(id: string): Promise<ActionRow> {
    const claimed = await db
      .update(a)
      .set({ status: 'executing' })
      .where(and(eq(a.id, id), inArray(a.status, ['approved'])))
      .returning();
    const row = claimed[0];
    if (!row) throw conflict('This request is not approved or already ran');
    const handler = handlerOf(row.kind);
    const system: Actor = { type: 'system', workspaceId: row.workspaceId };
    try {
      const result = await handler.execute(row);
      const [done] = await db
        .update(a)
        .set({ status: 'executed', executedAt: new Date(), result: (result ?? null) as never, error: null })
        .where(eq(a.id, id))
        .returning();
      await audit.record(system, `action.executed`, { type: 'action_request', id }, { kind: row.kind, diff: row.diff });
      return done!;
    } catch (err) {
      const message = (err as Error).message.slice(0, 1000);
      const [failed] = await db.update(a).set({ status: 'failed', executedAt: new Date(), error: message }).where(eq(a.id, id)).returning();
      await audit.record(system, `action.failed`, { type: 'action_request', id }, { kind: row.kind, error: message });
      void notify.send(row.workspaceId, `Orbitry: action failed (${row.kind}): ${message}`);
      return failed!;
    }
  }

  return {
    kinds: () => [...handlers.keys()],

    /** Wait for background executions started so far. */
    async idle() {
      await Promise.all([...(running.get(ctx) ?? [])]);
    },

    /**
     * Ask for a write. Guardrails decide: run now, wait for a human, or reject.
     * `dryRun` returns the decision and diff without recording anything.
     */
    async propose(actor: Actor, raw: unknown) {
      const input = proposeInput.parse(raw);
      const handler = handlerOf(input.kind);
      requireScope(actor, handler.scope);
      const requester: Requester = actor.type;
      const prepared = await handler.prepare(actor, input.params, requester);
      const { outcome, notes } = prepared.decision;
      if (input.dryRun) {
        return { dryRun: true, kind: input.kind, outcome, notes, diff: prepared.diff, summary: prepared.summary };
      }
      const ttl = (await settings.guardrails(actor.workspaceId)).pendingTtlHours;
      const id = newId('act');
      const ref = actorRef(actor);
      const [row] = await db
        .insert(a)
        .values({
          id,
          workspaceId: actor.workspaceId,
          appId: prepared.appId,
          connectionId: prepared.connectionId,
          kind: input.kind,
          targetType: prepared.targetType,
          targetId: prepared.targetId,
          params: prepared.params,
          diff: prepared.diff,
          reason: input.reason ?? null,
          status: outcome === 'reject' ? 'rejected' : outcome === 'pending' ? 'pending' : 'approved',
          policyNotes: notes,
          requestedByType: ref.actorType,
          requestedById: ref.actorId,
          decidedBy: outcome === 'pending' ? null : 'guardrails',
          decidedAt: outcome === 'pending' ? null : new Date(),
          expiresAt: outcome === 'pending' ? new Date(Date.now() + ttl * 3_600_000) : null,
        })
        .returning();
      await audit.record(actor, 'action.requested', { type: 'action_request', id }, { kind: input.kind, outcome, diff: prepared.diff });

      if (outcome === 'pending') {
        void notify.send(
          actor.workspaceId,
          `Orbitry: approval needed: ${prepared.summary}${input.reason ? `\nReason: ${input.reason}` : ''}\nRequest ${id}`,
        );
        return { ...row!, summary: prepared.summary };
      }
      if (outcome === 'reject') return { ...row!, summary: prepared.summary };
      return { ...(await dispatch(id, input.kind)), summary: prepared.summary };
    },

    async approve(actor: Actor, id: string, note?: string) {
      const user = requireUser(actor);
      if (user.role === 'member') throw forbidden('Only owners and admins can approve');
      const row = await getRow(actor, id);
      if (row.status !== 'pending') throw conflict(`Request is ${row.status}`);
      if (row.expiresAt && row.expiresAt < new Date()) {
        await db.update(a).set({ status: 'expired' }).where(eq(a.id, id));
        throw conflict('Request expired');
      }
      // Re-check hard limits at approval time: budgets may have changed since the request.
      const handler = handlerOf(row.kind);
      const fresh = await handler.prepare(actor, row.params, 'user');
      if (fresh.decision.outcome === 'reject') {
        await db
          .update(a)
          .set({ status: 'rejected', decidedBy: 'guardrails', decidedAt: new Date(), policyNotes: fresh.decision.notes })
          .where(eq(a.id, id));
        throw new AppError('conflict', `Guardrails now reject this: ${fresh.decision.notes.join('; ')}`);
      }
      const flipped = await db
        .update(a)
        .set({ status: 'approved', decidedBy: user.userId, decidedAt: new Date(), decisionNote: note ?? null })
        .where(and(eq(a.id, id), eq(a.status, 'pending')))
        .returning({ id: a.id });
      if (!flipped.length) throw conflict('Request was decided by someone else');
      await audit.record(actor, 'action.approved', { type: 'action_request', id }, { kind: row.kind });
      return dispatch(id, row.kind);
    },

    async reject(actor: Actor, id: string, note?: string) {
      const user = requireUser(actor);
      if (user.role === 'member') throw forbidden('Only owners and admins can reject');
      const row = await getRow(actor, id);
      if (row.status !== 'pending') throw conflict(`Request is ${row.status}`);
      const [done] = await db
        .update(a)
        .set({ status: 'rejected', decidedBy: user.userId, decidedAt: new Date(), decisionNote: note ?? null })
        .where(and(eq(a.id, id), eq(a.status, 'pending')))
        .returning();
      await audit.record(actor, 'action.rejected', { type: 'action_request', id }, { kind: row.kind, note });
      return done!;
    },

    /** The requester (or an admin) can withdraw a pending request. */
    async cancel(actor: Actor, id: string) {
      const row = await getRow(actor, id);
      const ref = actorRef(actor);
      const isRequester = row.requestedByType === ref.actorType && row.requestedById === ref.actorId;
      const isAdmin = actor.type === 'user' && actor.role !== 'member';
      if (!isRequester && !isAdmin) throw forbidden('Only the requester or an admin can cancel');
      if (row.status !== 'pending') throw conflict(`Request is ${row.status}`);
      const [done] = await db.update(a).set({ status: 'canceled' }).where(eq(a.id, id)).returning();
      await audit.record(actor, 'action.canceled', { type: 'action_request', id });
      return done!;
    },

    async get(actor: Actor, id: string) {
      return getRow(actor, id);
    },

    async list(actor: Actor, raw: z.input<typeof listInput> = {}) {
      const q = listInput.parse(raw);
      if (!['campaigns:read', 'campaigns:write', 'reviews:read', 'content:read', 'audit:read'].some((s) => requireScopeSoft(actor, s as Scope))) {
        throw forbidden('Missing scope: campaigns:read');
      }
      const where = [eq(a.workspaceId, actor.workspaceId)];
      if (q.status?.length) where.push(inArray(a.status, q.status));
      const rows = await db.select().from(a).where(and(...where)).orderBy(desc(a.createdAt)).limit(q.limit);
      return rows.filter((r) => !r.appId || canAccessApp(actor, r.appId));
    },

    /** Scheduler: mark stale pending requests as expired. */
    async expirePending() {
      const res = await db
        .update(a)
        .set({ status: 'expired' })
        .where(and(eq(a.status, 'pending'), lt(a.expiresAt, new Date())))
        .returning({ id: a.id });
      return res.length;
    },
  };
}

function requireScopeSoft(actor: Actor, scope: Scope) {
  try {
    requireScope(actor, scope);
    return true;
  } catch {
    return false;
  }
}
