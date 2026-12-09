import {
  ConnectorError,
  chunkRange,
  defineConnector,
  parseDelimited,
  readError,
  toNumber,
  type MetricPoint,
} from '@orbitry/connector-sdk';
import { z } from 'zod';

const credentialsSchema = z.object({
  apiToken: z.string().min(20).describe('AppsFlyer API token V2 (Security center > API tokens)'),
});

const configSchema = z.object({
  appId: z
    .string()
    .regex(/^(id\d+|[a-zA-Z][\w]*(\.[\w]+)+)$/, 'iOS: id123456789, Android: com.example.app')
    .describe('AppsFlyer app id: id123456789 for iOS, the package name for Android'),
  host: z.string().default('hq1.appsflyer.com').describe('API host (hq1.appsflyer.com unless your account is elsewhere)'),
});

const slug = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.-]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'unknown';

/** Header names carry the API parameter in parentheses, e.g. "Media Source (pid)". */
function column(row: Record<string, string>, ...prefixes: string[]): string | undefined {
  for (const p of prefixes) {
    const key = Object.keys(row).find((k) => k === p || k.startsWith(`${p} (`));
    if (key) return row[key];
  }
  return undefined;
}

/**
 * Map the aggregate "partners by date" report. Installs are stored as `attributed_installs`
 * with source `appsflyer:<media source>` and the campaign name as campaignId, so they never
 * add up with store installs or ad-network self-reported installs. Exported for tests.
 */
export function mapPartnersByDate(csv: string, platform: 'ios' | 'android'): MetricPoint[] {
  const agg = new Map<string, MetricPoint>();
  for (const r of parseDelimited(csv)) {
    const date = column(r, 'Date');
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const media = column(r, 'Media Source') || 'organic';
    const campaign = column(r, 'Campaign') ?? '';
    const point: MetricPoint = {
      date,
      metric: 'attributed_installs',
      value: toNumber(column(r, 'Installs')),
      mode: 'set',
      platform,
      source: `appsflyer:${slug(media)}`,
      campaignId: campaign === 'None' ? '' : campaign,
    };
    // Agency rows can repeat a media source/campaign pair: sum them.
    const key = `${point.date}|${point.source}|${point.campaignId}`;
    const prev = agg.get(key);
    agg.set(key, prev ? { ...prev, value: prev.value + point.value } : point);
  }
  return [...agg.values()];
}

async function pull(
  f: typeof fetch,
  token: string,
  host: string,
  appId: string,
  from: string,
  to: string,
  signal?: AbortSignal,
): Promise<string> {
  const url = new URL(`https://${host}/api/agg-data/export/app/${encodeURIComponent(appId)}/partners_by_date_report/v5`);
  url.searchParams.set('from', from);
  url.searchParams.set('to', to);
  const res = await f(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'text/csv' }, signal });
  if (res.status === 401) throw new ConnectorError('AppsFlyer rejected the API token (401). Use an API token V2.', 401);
  if (res.status === 403) throw new ConnectorError('AppsFlyer Pull API is not enabled for this account or app (403).', 403);
  if (res.status === 429) throw new ConnectorError('AppsFlyer Pull API daily quota reached (429); the next sync will retry.', 429);
  if (!res.ok) throw await readError(res, 'AppsFlyer');
  return res.text();
}

export const appsflyer = defineConnector({
  id: 'appsflyer',
  category: 'attribution',
  name: 'AppsFlyer',
  description: 'Attributed installs per media source and campaign from the AppsFlyer Pull API (aggregate partners-by-date report).',
  docsUrl: 'https://support.appsflyer.com/hc/en-us/articles/207034346',
  capabilities: ['read:metrics'],
  scope: 'app',
  lookbackDays: 7,
  backfillDays: 30,
  // The Pull API has daily call quotas per report; a few syncs a day is plenty.
  minSyncIntervalMinutes: 360,
  credentialsSchema,
  configSchema,

  async testConnection({ credentials, config, fetch: f, signal }) {
    const day = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    await pull(f, credentials.apiToken, config.host, config.appId, day, day, signal);
  },

  async sync({ credentials, config, range, fetch: f, signal, logger }) {
    const platform = config.appId.startsWith('id') ? 'ios' : 'android';
    const metrics: MetricPoint[] = [];
    for (const w of chunkRange(range, 30)) {
      const csv = await pull(f, credentials.apiToken, config.host, config.appId, w.from, w.to, signal);
      metrics.push(...mapPartnersByDate(csv, platform));
    }
    logger.info('appsflyer sync', { appId: config.appId, points: metrics.length });
    return { metrics };
  },
});

export default appsflyer;
