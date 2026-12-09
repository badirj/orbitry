import { tables } from '@orbitry/db';
import { and, count, desc, eq, gte, inArray, isNull, lte } from 'drizzle-orm';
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

  function scopeWhere(actor: Actor, q: z.infer<typeof listInput>) {
    const where = [eq(r.workspaceId, actor.workspaceId), gte(r.reviewedAt, new Date(Date.now() - q.days * 86_400_000))];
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
      const [data, stats] = await Promise.all([
        db.select().from(r).where(where).orderBy(desc(r.reviewedAt)).limit(q.limit),
        db.select({ rating: r.rating, n: count() }).from(r).where(scopeWhere(actor, { ...q, maxRating: undefined, unanswered: undefined })).groupBy(r.rating),
      ]);
      const total = stats.reduce((s, x) => s + Number(x.n), 0);
      const sum = stats.reduce((s, x) => s + x.rating * Number(x.n), 0);
      return {
        data,
        summary: {
          total,
          averageRating: total ? Math.round((sum / total) * 100) / 100 : null,
          byRating: Object.fromEntries([1, 2, 3, 4, 5].map((k) => [k, Number(stats.find((x) => x.rating === k)?.n ?? 0)])),
        },
      };
    },
  };
}
