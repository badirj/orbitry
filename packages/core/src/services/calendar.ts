import { tables } from '@orbitry/db';
import { and, eq, gte, inArray, isNotNull, lte, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { canAccessApp, requireScope, type Actor } from '../actor';
import type { CoreContext } from '../context';
import { badRequest } from '../errors';
import { actionsService } from './actions';
import { auditService } from './audit';
import { contentService } from './content';

export const postingInput = z.object({
  timezone: z.string().refine((tz) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, 'Unknown timezone (use an IANA name like Europe/Istanbul)'),
  slots: z
    .array(z.object({ day: z.number().int().min(0).max(6), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'HH:MM, 24h') }))
    .max(100),
});
export type Posting = z.infer<typeof postingInput>;

export const DEFAULT_POSTING: Posting = {
  timezone: 'UTC',
  // Weekdays at 09:00 and 18:00, weekends at 11:00: a sane starting rhythm.
  slots: [1, 2, 3, 4, 5].flatMap((day) => [{ day, time: '09:00' }, { day, time: '18:00' }]).concat([{ day: 6, time: '11:00' }, { day: 0, time: '11:00' }]),
};

/** Offset (ms) of a timezone at an instant: local wall time minus UTC. */
function tzOffset(at: Date, timeZone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  const wall = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
  return wall - Math.floor(at.getTime() / 1000) * 1000;
}

/** The UTC instant of a wall-clock time in a timezone (DST-safe for real times). */
export function zonedToUtc(year: number, month: number, day: number, hh: number, mm: number, timeZone: string): Date {
  const guess = Date.UTC(year, month - 1, day, hh, mm);
  let at = new Date(guess - tzOffset(new Date(guess), timeZone));
  at = new Date(guess - tzOffset(at, timeZone));
  return at;
}

/** Slot instants in [from, to), in order. */
export function slotInstants(posting: Posting, from: Date, to: Date): Date[] {
  const out: Date[] = [];
  // Walk local days from one day before (timezones) to one after.
  for (let t = from.getTime() - 86_400_000; t < to.getTime() + 86_400_000; t += 86_400_000) {
    const local = new Date(t + tzOffset(new Date(t), posting.timezone));
    const [y, m, d, dow] = [local.getUTCFullYear(), local.getUTCMonth() + 1, local.getUTCDate(), local.getUTCDay()];
    for (const s of posting.slots) {
      if (s.day !== dow) continue;
      const [hh, mm] = s.time.split(':').map(Number) as [number, number];
      const at = zonedToUtc(y, m, d, hh, mm, posting.timezone);
      if (at >= from && at < to) out.push(at);
    }
  }
  return [...new Map(out.map((d) => [d.getTime(), d])).values()].sort((a, b) => a.getTime() - b.getTime());
}

export function calendarService(ctx: CoreContext) {
  const { db } = ctx;
  const p = tables.posts;
  const audit = auditService(ctx);
  const content = contentService(ctx);
  const actions = actionsService(ctx);

  async function posting(workspaceId: string): Promise<Posting> {
    const [row] = await db.select({ posting: tables.workspaceSettings.posting }).from(tables.workspaceSettings).where(eq(tables.workspaceSettings.workspaceId, workspaceId));
    return row?.posting ? postingInput.parse(row.posting) : DEFAULT_POSTING;
  }

  /** Times already taken by planned, scheduled or published posts. */
  async function taken(workspaceId: string, from: Date, to: Date) {
    const rows = await db
      .select({ plannedAt: p.plannedAt, scheduledAt: p.scheduledAt })
      .from(p)
      .where(
        and(
          eq(p.workspaceId, workspaceId),
          or(and(isNotNull(p.scheduledAt), gte(p.scheduledAt, from), lte(p.scheduledAt, to)), and(eq(p.status, 'draft'), isNotNull(p.plannedAt), gte(p.plannedAt, from), lte(p.plannedAt, to))),
        ),
      );
    return new Set(rows.map((r) => (r.scheduledAt ?? r.plannedAt)!.getTime()));
  }

  return {
    async getPosting(actor: Actor) {
      requireScope(actor, 'content:read');
      return posting(actor.workspaceId);
    },

    async setPosting(actor: Actor, raw: unknown) {
      requireScope(actor, 'content:write');
      const input = postingInput.parse(raw);
      await db
        .insert(tables.workspaceSettings)
        .values({ workspaceId: actor.workspaceId, posting: input })
        .onConflictDoUpdate({ target: tables.workspaceSettings.workspaceId, set: { posting: input, updatedAt: new Date() } });
      await audit.record(actor, 'posting.updated', { type: 'workspace', id: actor.workspaceId }, { timezone: input.timezone, slots: input.slots.length });
      return input;
    },

    /** Posts and free slots between from and to (max 62 days). */
    async view(actor: Actor, q: { from: string; to: string; appId?: string }) {
      requireScope(actor, 'content:read');
      const from = new Date(q.from);
      const to = new Date(q.to);
      if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) throw badRequest('from and to must be ISO times, from < to');
      if (to.getTime() - from.getTime() > 62 * 86_400_000) throw badRequest('At most 62 days per request');
      const where = [
        eq(p.workspaceId, actor.workspaceId),
        // A post's calendar time: scheduled time, else its planned time, else when it was last touched (published history).
        sql`coalesce(${p.scheduledAt}, ${p.plannedAt}) between ${from.toISOString()} and ${to.toISOString()}`,
      ];
      if (q.appId) where.push(eq(p.appId, q.appId));
      const rows = await db.select().from(p).where(and(...where));
      const visible = rows.filter((r) => !r.appId || canAccessApp(actor, r.appId));
      const targets = visible.length ? await db.select().from(tables.postTargets).where(inArray(tables.postTargets.postId, visible.map((r) => r.id))) : [];
      const pend = await db
        .select({ targetId: tables.actionRequests.targetId, id: tables.actionRequests.id })
        .from(tables.actionRequests)
        .where(and(eq(tables.actionRequests.workspaceId, actor.workspaceId), eq(tables.actionRequests.kind, 'content.publish'), eq(tables.actionRequests.status, 'pending')));
      const cfg = await posting(actor.workspaceId);
      const used = new Set(visible.map((r) => (r.scheduledAt ?? r.plannedAt)!.getTime()));
      return {
        posting: cfg,
        posts: visible
          .map((r) => ({
            id: r.id,
            appId: r.appId,
            title: r.title,
            caption: r.caption,
            assetId: r.assetId,
            status: r.status,
            at: (r.scheduledAt ?? r.plannedAt)!.toISOString(),
            pendingRequestId: pend.find((x) => x.targetId === r.id)?.id ?? null,
            providers: targets.filter((t) => t.postId === r.id).map((t) => ({ provider: t.provider, status: t.status, url: t.url })),
          }))
          .sort((a, b) => a.at.localeCompare(b.at)),
        freeSlots: slotInstants(cfg, new Date(Math.max(from.getTime(), Date.now())), to)
          .filter((d) => !used.has(d.getTime()))
          .map((d) => d.toISOString()),
      };
    },

    /** Next free slot after now (or after `after`), within 60 days. */
    async nextSlot(workspaceId: string, after = new Date()) {
      const cfg = await posting(workspaceId);
      const horizon = new Date(after.getTime() + 60 * 86_400_000);
      const used = await taken(workspaceId, after, horizon);
      // Two minutes of headroom: approving and uploading takes a moment.
      const start = new Date(after.getTime() + 120_000);
      return slotInstants(cfg, start, horizon).find((d) => !used.has(d.getTime())) ?? null;
    },

    /**
     * Buffer-style queue: put a draft in the next free slot and ask to publish it then.
     * The publish request goes through guardrails like any other (it may wait for approval).
     */
    async queue(actor: Actor, postId: string, reason?: string) {
      requireScope(actor, 'content:write');
      const post = await content.getPost(actor, postId);
      if (post.status !== 'draft') throw badRequest(`Only drafts can be queued (post is ${post.status})`);
      const slot = await this.nextSlot(actor.workspaceId);
      if (!slot) throw badRequest('No free posting slot in the next 60 days: add slots in the calendar settings');
      await db.update(p).set({ plannedAt: slot, updatedAt: new Date() }).where(eq(p.id, postId));
      const request = await actions.propose(actor, { kind: 'content.publish', params: { postId, scheduledAt: slot.toISOString() }, reason: reason ?? 'Queued in the next posting slot' });
      return { slot: slot.toISOString(), request };
    },

    /** Drag and drop on the calendar: drafts get a new planned time, scheduled posts a new publish time. */
    async move(actor: Actor, postId: string, at: string) {
      requireScope(actor, 'content:write');
      const when = new Date(at);
      if (Number.isNaN(when.getTime())) throw badRequest('at must be an ISO time');
      const post = await content.getPost(actor, postId);
      if (post.status === 'scheduled') return content.reschedule(actor, postId, when);
      if (post.status !== 'draft') throw badRequest(`A ${post.status} post cannot move`);
      const moved = await content.updatePost(actor, postId, { plannedAt: when.toISOString() });
      // A queued draft waits on a publish request: keep the request's time in step with the calendar.
      const ar = tables.actionRequests;
      const pending = await db.select().from(ar).where(and(eq(ar.workspaceId, actor.workspaceId), eq(ar.kind, 'content.publish'), eq(ar.targetId, postId), eq(ar.status, 'pending')));
      for (const r of pending) await db.update(ar).set({ params: { ...r.params, scheduledAt: when.toISOString() } }).where(eq(ar.id, r.id));
      return moved;
    },
  };
}
