import { METRICS, metricKind, type MetricPoint } from '@orbitry/connector-sdk';
import { tables, type Database } from '@orbitry/db';
import { and, eq, gte, inArray, lte, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { canAccessApp, requireScope, type Actor } from '../actor';
import type { CoreContext } from '../context';
import { badRequest, notFound } from '../errors';
import { newId } from '../ids';

const m = tables.dailyMetrics;

export const GROUP_BY = ['date', 'app', 'platform', 'country', 'source', 'campaign'] as const;
export type GroupBy = (typeof GROUP_BY)[number];

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

export const metricsQueryInput = z.object({
  metrics: z.array(z.string().min(1)).min(1).max(30),
  from: day,
  to: day,
  appIds: z.array(z.string()).optional(),
  groupBy: z.array(z.enum(GROUP_BY)).default([]),
  filters: z
    .object({
      platform: z.array(z.string()).optional(),
      country: z.array(z.string()).optional(),
      source: z.array(z.string()).optional(),
    })
    .default({}),
});
export type MetricsQuery = z.input<typeof metricsQueryInput>;

export interface MetricsRow {
  date?: string;
  appId?: string;
  platform?: string;
  country?: string;
  source?: string;
  campaignId?: string;
  metrics: Record<string, number>;
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function today(): string {
  return new Date().toISOString().slice(0, 10);
}

type Key = { appId: string; date: string; platform: string; country: string; source: string; campaignId: string; metric: string };

/**
 * Write metric points for one app. `increment` points are summed into the stored value,
 * `set` points overwrite it. Points are merged in memory first so one statement never
 * touches the same row twice.
 */
export async function writeMetricPoints(
  db: Database,
  workspaceId: string,
  appId: string,
  defaultSource: string,
  points: MetricPoint[],
): Promise<number> {
  const merged = { set: new Map<string, Key & { value: number }>(), increment: new Map<string, Key & { value: number }>() };
  for (const p of points) {
    if (!Number.isFinite(p.value)) continue;
    const key: Key = {
      appId,
      date: p.date,
      platform: p.platform ?? 'all',
      country: (p.country ?? 'ZZ').toUpperCase(),
      source: p.source ?? defaultSource,
      campaignId: p.campaignId ?? '',
      metric: p.metric,
    };
    const k = Object.values(key).join('|');
    const bucket = merged[p.mode];
    const prev = bucket.get(k);
    bucket.set(k, { ...key, value: p.mode === 'increment' && prev ? prev.value + p.value : p.value });
  }

  const target = [m.appId, m.date, m.platform, m.country, m.source, m.campaignId, m.metric];
  let written = 0;
  for (const mode of ['set', 'increment'] as const) {
    const rows = [...merged[mode].values()].map((r) => ({ id: newId('met'), workspaceId, ...r }));
    for (let i = 0; i < rows.length; i += 500) {
      const chunk = rows.slice(i, i + 500);
      await db
        .insert(m)
        .values(chunk)
        .onConflictDoUpdate({
          target,
          set: {
            value: mode === 'set' ? sql`excluded.value` : sql`${m.value} + excluded.value`,
            updatedAt: sql`now()`,
          },
        });
      written += chunk.length;
    }
  }
  return written;
}

export function metricsService(ctx: CoreContext) {
  const { db } = ctx;

  async function query(actor: Actor, raw: MetricsQuery): Promise<MetricsRow[]> {
    requireScope(actor, 'metrics:read');
    const q = metricsQueryInput.parse(raw);
    if (q.from > q.to) throw badRequest('`from` must be before `to`');

    let appIds = q.appIds;
    if (actor.type === 'api_key' && actor.appIds) {
      appIds = appIds ? appIds.filter((id) => canAccessApp(actor, id)) : actor.appIds;
      if (!appIds.length) return [];
    }

    const where: SQL[] = [
      eq(m.workspaceId, actor.workspaceId),
      inArray(m.metric, q.metrics),
      gte(m.date, q.from),
      lte(m.date, q.to),
    ];
    if (appIds?.length) where.push(inArray(m.appId, appIds));
    if (q.filters.platform?.length) where.push(inArray(m.platform, q.filters.platform));
    if (q.filters.country?.length) where.push(inArray(m.country, q.filters.country.map((c) => c.toUpperCase())));
    if (q.filters.source?.length) where.push(inArray(m.source, q.filters.source));

    // Always group by day so gauges can pick their latest value when dates are collapsed.
    const rows = await db
      .select({
        date: m.date,
        metric: m.metric,
        appId: m.appId,
        platform: m.platform,
        country: m.country,
        source: m.source,
        campaignId: m.campaignId,
        value: sql<number>`sum(${m.value})`.mapWith(Number),
      })
      .from(m)
      .where(and(...where))
      .groupBy(m.date, m.metric, m.appId, m.platform, m.country, m.source, m.campaignId);

    // Roll up in memory: rows are already per (day, dims); volumes are small per query.
    const keep = new Set(q.groupBy);
    const out = new Map<string, MetricsRow & { latest: Record<string, string> }>();
    for (const r of rows) {
      const row: MetricsRow = { metrics: {} };
      if (keep.has('date')) row.date = r.date;
      if (keep.has('app')) row.appId = r.appId;
      if (keep.has('platform')) row.platform = r.platform;
      if (keep.has('country')) row.country = r.country;
      if (keep.has('source')) row.source = r.source;
      if (keep.has('campaign')) row.campaignId = r.campaignId;
      const k = JSON.stringify([row.date, row.appId, row.platform, row.country, row.source, row.campaignId]);
      const agg = out.get(k) ?? { ...row, latest: {} };
      out.set(k, agg);

      const name = r.metric;
      if (metricKind(name) === 'gauge' && !keep.has('date')) {
        // Gauges: value at the latest day. Same-day values from different dims are summed.
        const latest = agg.latest[name];
        if (!latest || r.date > latest) {
          agg.latest[name] = r.date;
          agg.metrics[name] = r.value;
        } else if (r.date === latest) {
          agg.metrics[name] = (agg.metrics[name] ?? 0) + r.value;
        }
      } else {
        agg.metrics[name] = (agg.metrics[name] ?? 0) + r.value;
      }
    }

    return [...out.values()]
      .map(({ latest: _l, ...row }) => {
        // Sums of floating point money amounts drift (54.970000000000006); trim to 6 decimals.
        for (const k of Object.keys(row.metrics)) row.metrics[k] = Math.round(row.metrics[k]! * 1e6) / 1e6;
        return row;
      })
      .sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
  }

  return {
    query,
    catalog: () => Object.values(METRICS),

    /**
     * KPI summary for one app: current window vs. the previous window of the same length,
     * plus derived ratios (ROAS, CAC, trial->paid).
     */
    async overview(actor: Actor, appId: string, days = 7) {
      requireScope(actor, 'metrics:read');
      const [app] = await db
        .select({ id: tables.apps.id })
        .from(tables.apps)
        .where(and(eq(tables.apps.id, appId), eq(tables.apps.workspaceId, actor.workspaceId)));
      if (!app || !canAccessApp(actor, app.id)) throw notFound('App');
      const to = today();
      const from = addDays(to, -(days - 1));
      const prevTo = addDays(from, -1);
      const prevFrom = addDays(prevTo, -(days - 1));
      const names = [
        'spend',
        'installs',
        'ad_installs',
        'attributed_installs',
        'uninstalls',
        'trials_started',
        'trial_conversions',
        'new_subscriptions',
        'renewals',
        'refunds',
        'revenue',
        'ad_revenue',
        'ad_impressions',
        'redownloads',
        'mrr',
        'active_subscriptions',
        'active_trials',
        'active_users',
        'new_users',
        'sessions',
      ];
      const [cur] = await query(actor, { metrics: names, from, to, appIds: [appId] });
      const [prev] = await query(actor, { metrics: names, from: prevFrom, to: prevTo, appIds: [appId] });
      const c = cur?.metrics ?? {};
      const p = prev?.metrics ?? {};

      const ratio = (a?: number, b?: number) => (a !== undefined && b ? a / b : null);
      const derive = (x: Record<string, number>) => {
        const paid = (x.new_subscriptions ?? 0) + (x.trial_conversions ?? 0);
        return {
          // Ads shown in the app earn money too: ROAS counts both kinds of revenue.
          roas: x.revenue !== undefined || x.ad_revenue !== undefined ? ratio((x.revenue ?? 0) + (x.ad_revenue ?? 0), x.spend) : null,
          cac: paid ? ratio(x.spend, paid) : null,
          trial_to_paid: ratio(x.trial_conversions, x.trials_started),
        };
      };
      const change: Record<string, number | null> = {};
      for (const name of names) {
        const a = c[name];
        const b = p[name];
        change[name] = a !== undefined && b ? (a - b) / Math.abs(b) : null;
      }
      return {
        appId,
        window: { from, to, days },
        previousWindow: { from: prevFrom, to: prevTo },
        current: c,
        previous: p,
        change,
        derived: { current: derive(c), previous: derive(p) },
      };
    },
  };
}
