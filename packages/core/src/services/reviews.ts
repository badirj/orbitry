import { tables } from '@orbitry/db';
import { and, avg, count, desc, eq, gte, inArray, isNull, lt, lte } from 'drizzle-orm';
import { z } from 'zod';
import { requireScope, type Actor } from '../actor';
import type { CoreContext } from '../context';

const listInput = z.object({
  appId: z.string().optional(),
  provider: z.string().optional(),
  maxRating: z.number().int().min(1).max(5).optional(),
  unanswered: z.boolean().optional(),
  days: z.number().int().min(1).max(3650).default(30),
  limit: z.number().int().min(1).max(500).default(50),
});

export function reviewsService(ctx: CoreContext) {
  const { db } = ctx;
  const r = tables.reviews;

  /** `shift` moves the window back by whole periods: 1 is the period before this one. */
  function scopeWhere(actor: Actor, q: z.infer<typeof listInput>, shift = 0) {
    const span = q.days * 86_400_000;
    const end = Date.now() - shift * span;
    const where = [eq(r.workspaceId, actor.workspaceId), gte(r.reviewedAt, new Date(end - span))];
    if (shift) where.push(lt(r.reviewedAt, new Date(end)));
    if (q.appId) where.push(eq(r.appId, q.appId));
    if (q.provider) where.push(eq(r.provider, q.provider));
    if (q.maxRating) where.push(lte(r.rating, q.maxRating));
    if (q.unanswered) where.push(isNull(r.replyBody));
    if (actor.type === 'api_key' && actor.appIds?.length) where.push(inArray(r.appId, actor.appIds));
    return and(...where);
  }

  return {
    async list(actor: Actor, raw: z.input<typeof listInput> = {}) {
      requireScope(actor, 'reviews:read');
      const q = listInput.parse(raw);
      const where = scopeWhere(actor, q);
      const all = { ...q, maxRating: undefined, unanswered: undefined };
      const [data, stats, open, before] = await Promise.all([
        db.select().from(r).where(where).orderBy(desc(r.reviewedAt)).limit(q.limit),
        db.select({ rating: r.rating, n: count() }).from(r).where(scopeWhere(actor, all)).groupBy(r.rating),
        db.select({ n: count() }).from(r).where(scopeWhere(actor, { ...all, unanswered: true })),
        db.select({ avg: avg(r.rating), n: count() }).from(r).where(scopeWhere(actor, all, 1)),
      ]);
      const total = stats.reduce((s, x) => s + Number(x.n), 0);
      const sum = stats.reduce((s, x) => s + x.rating * Number(x.n), 0);
      return {
        data,
        summary: {
          total,
          averageRating: total ? Math.round((sum / total) * 100) / 100 : null,
          byRating: Object.fromEntries([1, 2, 3, 4, 5].map((k) => [k, Number(stats.find((x) => x.rating === k)?.n ?? 0)])),
          /** Reviews in the period with no reply yet. */
          unanswered: Number(open[0]?.n ?? 0),
          /** The same numbers for the period before, to say whether the rating is moving. */
          previous: { total: Number(before[0]?.n ?? 0), averageRating: before[0]?.avg == null ? null : Math.round(Number(before[0].avg) * 100) / 100 },
        },
      };
    },
  };
}
