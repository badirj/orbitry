import { tables } from '@orbitry/db';
import { and, asc, count, eq, gte, inArray, isNull } from 'drizzle-orm';
import { requireScope, hasScope, canAccessApp, type Actor } from '../actor';
import type { CoreContext } from '../context';
import { engagementService } from './engagement';
import { addDays, metricsService, today } from './metrics';

const SERIES = ['revenue', 'spend', 'installs', 'ad_installs', 'attributed_installs', 'trials_started', 'active_users'] as const;

/** The Home screen: what changed, what is next, what waits on you. One call. */
export function homeService(ctx: CoreContext) {
  const { db } = ctx;
  const metrics = metricsService(ctx);
  const engagement = engagementService(ctx);

  return {
    /** appId narrows the KPIs to one app (the switcher); the per-app list stays complete. */
    async summary(actor: Actor, days = 14, appId?: string) {
      requireScope(actor, 'apps:read');
      const to = addDays(today(), -1); // yesterday: today is never complete
      const from = addDays(to, -(days - 1));
      const prevTo = addDays(from, -1);
      const prevFrom = addDays(prevTo, -(days - 1));

      const allApps = await db.select().from(tables.apps).where(eq(tables.apps.workspaceId, actor.workspaceId)).orderBy(asc(tables.apps.createdAt));
      const apps = allApps.filter((a) => canAccessApp(actor, a.id));

      let kpis: Record<string, { total: number; previous: number; series: number[] }> = {};
      let byApp: { appId: string; revenue: number; spend: number; installs: number }[] = [];
      const scope = appId && apps.some((a) => a.id === appId) ? { appIds: [appId] } : {};
      if (hasScope(actor, 'metrics:read') && apps.length) {
        const [cur, prev, perApp] = await Promise.all([
          metrics.query(actor, { metrics: [...SERIES], from, to, groupBy: ['date'], ...scope }),
          metrics.query(actor, { metrics: [...SERIES], from: prevFrom, to: prevTo, ...scope }),
          metrics.query(actor, { metrics: ['revenue', 'spend', 'installs'], from, to, groupBy: ['app'] }),
        ]);
        const dates = Array.from({ length: days }, (_, i) => addDays(from, i));
        kpis = Object.fromEntries(
          SERIES.map((m) => {
            const series = dates.map((d) => cur.find((r) => r.date === d)?.metrics[m] ?? 0);
            // active_users is a gauge: the period value is the latest day, not a sum.
            const total = m === 'active_users' ? (series.findLast((v) => v > 0) ?? 0) : series.reduce((a, b) => a + b, 0);
            return [m, { total, previous: prev[0]?.metrics[m] ?? 0, series }];
          }),
        );
        byApp = perApp.map((r) => ({ appId: r.appId!, revenue: r.metrics.revenue ?? 0, spend: r.metrics.spend ?? 0, installs: r.metrics.installs ?? 0 }));
      }

      const p = tables.posts;
      const canContent = hasScope(actor, 'content:read');
      const upcoming = canContent
        ? (await db.select().from(p).where(and(eq(p.workspaceId, actor.workspaceId), eq(p.status, 'scheduled'), gte(p.scheduledAt, new Date()))).orderBy(asc(p.scheduledAt)).limit(5)).map((r) => ({
            id: r.id,
            title: r.title,
            caption: r.caption.slice(0, 140),
            at: r.scheduledAt!.toISOString(),
          }))
        : [];

      // Posting streak: consecutive weeks (Mon-Sun UTC, ending this week) with at least one published post.
      let streakWeeks = 0;
      let publishedThisWeek = 0;
      if (canContent) {
        const since = new Date(Date.now() - 53 * 7 * 86_400_000);
        const published = await db
          .select({ at: tables.postTargets.publishedAt })
          .from(tables.postTargets)
          .innerJoin(p, eq(p.id, tables.postTargets.postId))
          .where(and(eq(p.workspaceId, actor.workspaceId), eq(tables.postTargets.status, 'published'), gte(tables.postTargets.publishedAt, since)));
        const week = (d: Date) => {
          const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7)));
          return monday.toISOString().slice(0, 10);
        };
        const weeks = new Set(published.filter((r) => r.at).map((r) => week(r.at!)));
        const thisWeek = week(new Date());
        publishedThisWeek = published.filter((r) => r.at && week(r.at) === thisWeek).length;
        // The current week still counts as "alive" while it is running.
        let cursor = new Date();
        if (!weeks.has(thisWeek)) cursor = new Date(cursor.getTime() - 7 * 86_400_000);
        while (weeks.has(week(cursor))) {
          streakWeeks++;
          cursor = new Date(cursor.getTime() - 7 * 86_400_000);
        }
      }

      const [pending] = await db
        .select({ n: count() })
        .from(tables.actionRequests)
        .where(and(eq(tables.actionRequests.workspaceId, actor.workspaceId), eq(tables.actionRequests.status, 'pending')));
      const [unanswered] = hasScope(actor, 'reviews:read')
        ? await db
            .select({ n: count() })
            .from(tables.reviews)
            .where(and(eq(tables.reviews.workspaceId, actor.workspaceId), isNull(tables.reviews.replyBody), gte(tables.reviews.reviewedAt, new Date(Date.now() - 7 * 86_400_000))))
        : [{ n: 0 }];

      const content = hasScope(actor, 'content:read')
        ? await Promise.all([engagement.topPosts(actor, { days: 30, sort: 'views', limit: 3 }), engagement.openCount(actor.workspaceId)])
        : null;

      return {
        period: { from, to, previousFrom: prevFrom, previousTo: prevTo, days },
        apps: apps.map((a) => ({ id: a.id, name: a.name, iconUrl: a.iconUrl, ...(byApp.find((b) => b.appId === a.id) ?? { revenue: 0, spend: 0, installs: 0 }) })),
        kpis,
        upcoming,
        pendingApprovals: pending?.n ?? 0,
        unansweredReviews: unanswered?.n ?? 0,
        posting: { streakWeeks, publishedThisWeek },
        topPosts: content?.[0].data ?? [],
        contentTotals: content?.[0].totals ?? null,
        openComments: content?.[1] ?? 0,
      };
    },
  };
}
