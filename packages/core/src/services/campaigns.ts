import { tables } from '@orbitry/db';
import { and, desc, eq, inArray, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { canAccessApp, requireScope, type Actor } from '../actor';
import type { CoreContext } from '../context';
import { addDays, metricsService, today } from './metrics';

export const campaignsQueryInput = z.object({
  appId: z.string().optional(),
  provider: z.string().optional(),
  status: z.array(z.enum(['active', 'paused', 'archived', 'deleted', 'other'])).optional(),
  days: z.number().int().min(1).max(365).default(7),
});

const PERF = ['spend', 'impressions', 'clicks', 'ad_installs'] as const;

export function campaignsService(ctx: CoreContext) {
  const { db } = ctx;
  const metrics = metricsService(ctx);

  return {
    /** Campaigns with performance over the last `days` days, highest spend first. */
    async list(actor: Actor, raw: z.input<typeof campaignsQueryInput> = {}) {
      requireScope(actor, 'campaigns:read');
      const q = campaignsQueryInput.parse(raw);
      const c = tables.campaigns;
      const where: SQL[] = [eq(c.workspaceId, actor.workspaceId)];
      if (q.appId) where.push(eq(c.appId, q.appId));
      if (q.provider) where.push(eq(c.provider, q.provider));
      if (q.status?.length) where.push(inArray(c.status, q.status));
      const rows = (await db.select().from(c).where(and(...where)).orderBy(desc(c.syncedAt))).filter((r) =>
        canAccessApp(actor, r.appId),
      );
      if (!rows.length) return { window: null, data: [] };

      const to = today();
      const from = addDays(to, -(q.days - 1));
      // Reuse the metrics query so scope and app restrictions apply the same way.
      const perf = await metrics.query(
        actor,
        {
          metrics: [...PERF],
          from,
          to,
          appIds: [...new Set(rows.map((r) => r.appId))],
          groupBy: ['app', 'source', 'campaign'],
        },
      ).catch((err) => {
        // A key with campaigns:read but not metrics:read still gets the list, without numbers.
        if ((err as { code?: string }).code === 'forbidden') return [];
        throw err;
      });
      const byKey = new Map(perf.map((p) => [`${p.appId}|${p.source}|${p.campaignId}`, p.metrics]));

      const data = rows
        .map((r) => {
          const m = byKey.get(`${r.appId}|${r.provider}|${r.externalId}`) ?? {};
          const spend = m.spend ?? 0;
          const installs = m.ad_installs ?? 0;
          const clicks = m.clicks ?? 0;
          const impressions = m.impressions ?? 0;
          return {
            id: r.id,
            appId: r.appId,
            provider: r.provider,
            externalId: r.externalId,
            name: r.name,
            status: r.status,
            rawStatus: r.rawStatus,
            objective: r.objective,
            dailyBudget: r.dailyBudget,
            lifetimeBudget: r.lifetimeBudget,
            performance: {
              spend,
              impressions,
              clicks,
              installs,
              cpi: installs ? spend / installs : null,
              ctr: impressions ? clicks / impressions : null,
              cpm: impressions ? (spend / impressions) * 1000 : null,
            },
          };
        })
        .sort((a, b) => b.performance.spend - a.performance.spend);
      return { window: { from, to, days: q.days }, data };
    },
  };
}
