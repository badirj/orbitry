import { ConnectorError, addDays, chunkRange, defineConnector, readError, toNumber, type MetricPoint, type Platform } from '@orbitry/connector-sdk';
import { z } from 'zod';

const credentialsSchema = z.object({
  reportKey: z.string().min(20).describe('Report Key from the AppLovin dashboard: Account > Keys (not the SDK key)'),
});

const configSchema = z.object({
  packageName: z
    .string()
    .optional()
    .describe('Only count this app: its package name (Android) or bundle id (iOS). Leave empty to count every app in the account'),
});

/** The API only answers for the last 45 days. */
const WINDOW_DAYS = 45;
const COLUMNS = 'day,package_name,platform,country,estimated_revenue,impressions';

interface Row {
  day?: string;
  package_name?: string;
  platform?: string;
  country?: string;
  estimated_revenue?: string | number;
  impressions?: string | number;
}

export function platformOf(p?: string): Platform {
  if (p === 'ios') return 'ios';
  if (p === 'android' || p === 'fireos') return 'android';
  return 'other';
}

/** Sum rows per day, platform and country. Values come back as strings. Exported for tests. */
export function mapMaxRows(rows: Row[]): MetricPoint[] {
  const agg = new Map<string, MetricPoint>();
  const add = (date: string, metric: 'ad_revenue' | 'ad_impressions', value: number, platform: Platform, country: string) => {
    const key = `${date}|${metric}|${platform}|${country}`;
    const prev = agg.get(key);
    if (prev) prev.value += value;
    else agg.set(key, { date, metric, value, mode: 'set', platform, country, source: 'applovin-max' });
  };
  for (const r of rows) {
    if (!r.day || !/^\d{4}-\d{2}-\d{2}$/.test(r.day)) continue;
    const platform = platformOf(r.platform);
    const country = (r.country || 'ZZ').toUpperCase();
    add(r.day, 'ad_revenue', toNumber(r.estimated_revenue), platform, country);
    add(r.day, 'ad_impressions', toNumber(r.impressions), platform, country);
  }
  return [...agg.values()].map((p) => ({ ...p, value: p.metric === 'ad_revenue' ? Math.round(p.value * 10000) / 10000 : p.value }));
}

async function report(f: typeof fetch, key: string, from: string, to: string, packageName: string | undefined, signal?: AbortSignal): Promise<Row[]> {
  const url = new URL('https://r.applovin.com/maxReport');
  url.searchParams.set('api_key', key);
  url.searchParams.set('start', from);
  url.searchParams.set('end', to);
  url.searchParams.set('columns', COLUMNS);
  url.searchParams.set('format', 'json');
  url.searchParams.set('not_zero', '1');
  if (packageName) url.searchParams.set('filter_package_name', packageName);
  const res = await f(url, { signal });
  if (res.status === 401 || res.status === 403) throw new ConnectorError('AppLovin rejected the Report Key. Use the Report Key from Account > Keys, not the SDK key.', 401);
  if (!res.ok) throw await readError(res, 'AppLovin MAX');
  const body = (await res.json()) as { code?: number; results?: Row[]; message?: string };
  if (body.code !== undefined && body.code !== 200) throw new ConnectorError(`AppLovin MAX answered ${body.code}${body.message ? `: ${body.message}` : ''}`);
  return body.results ?? [];
}

export const applovinMax = defineConnector({
  id: 'applovin-max',
  category: 'revenue',
  name: 'AppLovin MAX',
  description: 'Estimated ad revenue and impressions per day, platform and country from the MAX Revenue Reporting API.',
  docsUrl: 'https://support.applovin.com/en/max/reporting-apis/revenue-reporting-api',
  capabilities: ['read:metrics'],
  scope: 'app',
  lookbackDays: 3,
  backfillDays: 30,
  minSyncIntervalMinutes: 60,
  credentialsSchema,
  configSchema,

  async testConnection({ credentials, config, fetch: f, signal }) {
    const day = addDays(new Date().toISOString().slice(0, 10), -1);
    await report(f, credentials.reportKey, day, day, config.packageName, signal);
  },

  async sync({ credentials, config, range, fetch: f, signal, logger }) {
    const oldest = addDays(new Date().toISOString().slice(0, 10), -(WINDOW_DAYS - 1));
    const from = range.from < oldest ? oldest : range.from;
    if (from > range.to) return { metrics: [] };
    const rows: Row[] = [];
    for (const w of chunkRange({ from, to: range.to }, 31)) rows.push(...(await report(f, credentials.reportKey, w.from, w.to, config.packageName, signal)));
    const metrics = mapMaxRows(rows);
    logger.info('applovin-max sync', { rows: rows.length, points: metrics.length });
    return { metrics };
  },
});

export default applovinMax;
