import type { PostMetrics } from '@orbitry/db';
import { tables } from '@orbitry/db';
import { and, count, desc, eq, gte, inArray, isNotNull, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { canAccessApp, requireScope, type Actor } from '../actor';
import type { CoreContext } from '../context';
import { badRequest, notFound } from '../errors';
import { decidePublishing } from '../guardrails';
import { newId } from '../ids';
import { loadConnection, type ActionHandler } from './actions';
import { auditService } from './audit';
import { settingsService } from './settings';

const COUNTERS = ['views', 'reach', 'likes', 'comments', 'shares', 'saves', 'watchTimeSeconds'] as const;

/** Stats keep changing for weeks; after 90 days a post is history. */
const TRACK_DAYS = 90;
const INSIGHTS_EVERY_MS = 60 * 60_000;
const COMMENTS_EVERY_MS = 15 * 60_000;
/** Comment fetches are one API call per post: cap them per run to respect platform quotas. */
const COMMENT_POSTS_PER_RUN = 25;

const topInput = z.object({
  appId: z.string().optional(),
  days: z.number().int().min(1).max(365).default(30),
  sort: z.enum(['views', 'engagement', 'likes', 'comments', 'shares']).default('views'),
  limit: z.number().int().min(1).max(100).default(10),
});

const inboxInput = z.object({
  status: z.enum(['open', 'replied', 'done', 'all']).default('open'),
  appId: z.string().optional(),
  postId: z.string().optional(),
  provider: z.string().optional(),
  limit: z.number().int().min(1).max(200).default(50),
});

export type PostStats = Required<{ [K in (typeof COUNTERS)[number]]: number }> & { engagementRate: number | null };

/** Sum targets' counters; engagement = interactions / views (or reach when the platform has no views). */
export function sumMetrics(list: (PostMetrics | null | undefined)[]): PostStats {
  const out = Object.fromEntries(COUNTERS.map((k) => [k, 0])) as PostStats;
  for (const m of list) for (const k of COUNTERS) out[k] += Number(m?.[k] ?? 0);
  const base = out.views || out.reach;
  out.engagementRate = base ? Math.round(((out.likes + out.comments + out.shares + out.saves) / base) * 10_000) / 10_000 : null;
  return out;
}

export function engagementService(ctx: CoreContext) {
  const { db } = ctx;
  const t = tables.postTargets;
  const p = tables.posts;
  const c = tables.comments;
  const audit = auditService(ctx);

  /** Only posts the actor's key may see (app-scoped API keys). */
  const visible = (actor: Actor, appId: string | null) => !appId || canAccessApp(actor, appId);

  return {
    /**
     * Pull fresh counters and new comments for recently published posts. Called by the worker each tick;
     * cheap when nothing is due. `postId` + `force` refresh one post now (the dashboard's refresh button).
     */
    async refresh(opts: { workspaceId?: string; postId?: string; force?: boolean } = {}) {
      const now = Date.now();
      const where = [eq(t.status, 'published'), isNotNull(t.externalId), gte(t.publishedAt, new Date(now - TRACK_DAYS * 86_400_000))];
      if (opts.postId) where.push(eq(t.postId, opts.postId));
      if (opts.workspaceId) where.push(eq(p.workspaceId, opts.workspaceId));
      const rows = await db
        .select({ target: t, workspaceId: p.workspaceId })
        .from(t)
        .innerJoin(p, eq(p.id, t.postId))
        .where(and(...where))
        .orderBy(desc(t.publishedAt))
        .limit(500);

      const byConnection = new Map<string, typeof rows>();
      for (const r of rows) byConnection.set(r.target.connectionId, [...(byConnection.get(r.target.connectionId) ?? []), r]);

      let insights = 0;
      let newComments = 0;
      let commentBudget = COMMENT_POSTS_PER_RUN;
      const errors: { connectionId: string; error: string }[] = [];

      for (const [connectionId, list] of byConnection) {
        try {
          const { connector, actionCtx } = await loadConnection(ctx, connectionId);
          const pub = connector.publisher;
          if (!pub) continue;

          const dueInsights = list.filter((r) => opts.force || !r.target.metricsAt || now - r.target.metricsAt.getTime() > INSIGHTS_EVERY_MS);
          if (pub.insights && dueInsights.length) {
            for (let i = 0; i < dueInsights.length; i += 50) {
              const chunk = dueInsights.slice(i, i + 50);
              const got = await pub.insights(actionCtx, chunk.map((r) => r.target.externalId!));
              const byId = new Map(got.map((x) => [x.externalId, x]));
              for (const r of chunk) {
                const m = byId.get(r.target.externalId!);
                const metrics: PostMetrics | null = m ? Object.fromEntries(COUNTERS.map((k) => [k, m[k] ?? null])) : r.target.metrics;
                await db.update(t).set({ metrics, metricsAt: new Date() }).where(eq(t.id, r.target.id));
                if (m) insights++;
              }
            }
          }

          if (pub.comments) {
            const dueComments = list
              .filter((r) => opts.force || !r.target.commentsAt || now - r.target.commentsAt.getTime() > COMMENTS_EVERY_MS)
              .slice(0, opts.force ? 50 : commentBudget);
            commentBudget -= dueComments.length;
            for (const r of dueComments) {
              const fetched = await pub.comments.list(actionCtx, { postExternalId: r.target.externalId!, since: r.target.commentsAt?.toISOString() ?? null });
              const fresh = fetched.filter((x) => !x.mine && !x.parentExternalId && x.text.trim());
              if (fresh.length) {
                const inserted = await db
                  .insert(c)
                  .values(
                    fresh.map((x) => ({
                      id: newId('cmt'),
                      workspaceId: r.workspaceId,
                      postId: r.target.postId,
                      targetId: r.target.id,
                      connectionId,
                      provider: r.target.provider,
                      externalId: x.externalId,
                      author: x.author ?? null,
                      body: x.text.slice(0, 5000),
                      likeCount: x.likeCount ?? null,
                      commentedAt: new Date(x.createdAt),
                    })),
                  )
                  .onConflictDoNothing()
                  .returning({ id: c.id });
                newComments += inserted.length;
              }
              await db.update(t).set({ commentsAt: new Date() }).where(eq(t.id, r.target.id));
            }
          }
        } catch (err) {
          const error = (err as Error).message;
          errors.push({ connectionId, error });
          ctx.logger.warn('engagement refresh failed', { connectionId, error });
        }
      }
      return { insights, newComments, errors };
    },

    /** Refresh one post on demand. */
    async refreshPost(actor: Actor, postId: string) {
      requireScope(actor, 'content:read');
      const [post] = await db.select().from(p).where(and(eq(p.id, postId), eq(p.workspaceId, actor.workspaceId)));
      if (!post || !visible(actor, post.appId)) throw notFound('Post');
      return this.refresh({ postId, force: true });
    },

    /** Published posts ranked by performance, with per-platform breakdown. */
    async topPosts(actor: Actor, raw: z.input<typeof topInput> = {}) {
      requireScope(actor, 'content:read');
      const q = topInput.parse(raw);
      const where = [eq(p.workspaceId, actor.workspaceId), inArray(p.status, ['published', 'partial']), gte(p.updatedAt, new Date(Date.now() - q.days * 86_400_000))];
      if (q.appId) where.push(eq(p.appId, q.appId));
      const posts = (await db.select().from(p).where(and(...where)).orderBy(desc(p.updatedAt)).limit(500)).filter((x) => visible(actor, x.appId));
      if (!posts.length) return { data: [], totals: sumMetrics([]) };
      const targets = await db.select().from(t).where(inArray(t.postId, posts.map((x) => x.id)));
      const data = posts.map((post) => {
        const mine = targets.filter((x) => x.postId === post.id && x.status === 'published');
        return {
          id: post.id,
          appId: post.appId,
          title: post.title,
          caption: post.caption,
          publishedAt: mine.map((x) => x.publishedAt?.toISOString()).filter(Boolean).sort()[0] ?? null,
          stats: sumMetrics(mine.map((x) => x.metrics)),
          platforms: mine.map((x) => ({ provider: x.provider, url: x.url, metrics: x.metrics, metricsAt: x.metricsAt })),
        };
      });
      const key = (x: (typeof data)[number]) => (q.sort === 'engagement' ? (x.stats.engagementRate ?? 0) : x.stats[q.sort]);
      data.sort((a, b) => key(b) - key(a));
      return { data: data.slice(0, q.limit), totals: sumMetrics(data.map((x) => x.stats)) };
    },

    /** The inbox: comments on your posts, newest first. */
    async listComments(actor: Actor, raw: z.input<typeof inboxInput> = {}) {
      requireScope(actor, 'content:read');
      const q = inboxInput.parse(raw);
      const where = [eq(c.workspaceId, actor.workspaceId)];
      if (q.status === 'open') where.push(isNull(c.replyBody), isNull(c.doneAt));
      if (q.status === 'replied') where.push(isNotNull(c.replyBody));
      if (q.status === 'done') where.push(isNotNull(c.doneAt), isNull(c.replyBody));
      if (q.postId) where.push(eq(c.postId, q.postId));
      if (q.provider) where.push(eq(c.provider, q.provider));
      if (q.appId) where.push(eq(p.appId, q.appId));
      const rows = await db
        .select({ comment: c, post: { id: p.id, appId: p.appId, title: p.title, caption: p.caption }, url: t.url })
        .from(c)
        .innerJoin(p, eq(p.id, c.postId))
        .innerJoin(t, eq(t.id, c.targetId))
        .where(and(...where))
        .orderBy(desc(c.commentedAt))
        .limit(q.limit);
      const [open] = await db
        .select({ n: count() })
        .from(c)
        .where(and(eq(c.workspaceId, actor.workspaceId), isNull(c.replyBody), isNull(c.doneAt)));
      return {
        data: rows.filter((r) => visible(actor, r.post.appId)).map((r) => ({ ...r.comment, post: r.post, postUrl: r.url })),
        open: Number(open?.n ?? 0),
      };
    },

    async getComment(actor: Actor, id: string) {
      requireScope(actor, 'content:read');
      const [row] = await db
        .select({ comment: c, post: p })
        .from(c)
        .innerJoin(p, eq(p.id, c.postId))
        .where(and(eq(c.id, id), eq(c.workspaceId, actor.workspaceId)));
      if (!row || !visible(actor, row.post.appId)) throw notFound('Comment');
      return row;
    },

    /** Done without replying (spam, nothing to say), or back to open. */
    async setDone(actor: Actor, id: string, done: boolean) {
      requireScope(actor, 'content:write');
      await this.getComment(actor, id);
      const [row] = await db.update(c).set({ doneAt: done ? new Date() : null }).where(eq(c.id, id)).returning();
      await audit.record(actor, done ? 'comment.done' : 'comment.reopened', { type: 'comment', id });
      return row;
    },

    /** Unanswered comment counts per day, for the Home screen. */
    async openCount(workspaceId: string) {
      const [row] = await db.select({ n: count() }).from(c).where(and(eq(c.workspaceId, workspaceId), isNull(c.replyBody), isNull(c.doneAt)));
      return Number(row?.n ?? 0);
    },
  };
}

/** comment.reply goes through guardrails like every write: an agent's reply is public speech in your name. */
export function engagementHandlers(ctx: CoreContext): ActionHandler[] {
  const settings = settingsService(ctx);
  const c = tables.comments;
  return [
    {
      kind: 'comment.reply',
      scope: 'content:write',
      async prepare(actor, raw, requester) {
        const q = z.object({ commentId: z.string(), text: z.string().trim().min(1) }).parse(raw);
        const svc = engagementService(ctx);
        const { comment, post } = await svc.getComment(actor, q.commentId);
        const connector = ctx.registry.get(comment.provider);
        const actions = connector?.publisher?.comments;
        if (!actions) throw badRequest(`${connector?.name ?? comment.provider} does not support comment replies`);
        if (q.text.length > actions.maxReplyLength) throw badRequest(`${connector!.name} replies are limited to ${actions.maxReplyLength} characters (got ${q.text.length})`);
        const decision = decidePublishing(await settings.guardrails(actor.workspaceId), requester);
        if (comment.replyBody) decision.notes.push('Adds another reply; the earlier one stays');
        return {
          appId: post.appId,
          connectionId: comment.connectionId,
          targetType: 'comment',
          targetId: comment.id,
          params: { commentId: comment.id, text: q.text },
          diff: { reply: [comment.replyBody, q.text] },
          decision,
          summary: `Reply to ${comment.author ? `@${comment.author}` : 'a comment'} on ${connector!.name}: "${comment.body.slice(0, 60)}"`,
        };
      },
      async execute(req) {
        const [row] = await ctx.db.select({ comment: c, target: tables.postTargets }).from(c).innerJoin(tables.postTargets, eq(tables.postTargets.id, c.targetId)).where(eq(c.id, req.targetId!));
        if (!row) throw notFound('Comment');
        const { connector, actionCtx } = await loadConnection(ctx, row.comment.connectionId);
        const text = String(req.params.text);
        const res = await connector.publisher!.comments!.reply(actionCtx, { postExternalId: row.target.externalId!, commentId: row.comment.externalId, text });
        await ctx.db.update(c).set({ replyBody: text, repliedAt: new Date() }).where(eq(c.id, row.comment.id));
        return { replied: true, externalId: res.externalId };
      },
    },
  ];
}
