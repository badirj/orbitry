import { ConnectorError, chunkRange, defineConnector, readError, toNumber, type MetricPoint, type Platform } from '@orbitry/connector-sdk';
import { z } from 'zod';

const credentialsSchema = z.object({
  clientId: z.string().min(10).describe('OAuth client id from Google Cloud (APIs & Services > Credentials)'),
  clientSecret: z.string().min(5).describe('OAuth client secret'),
  refreshToken: z.string().min(10).describe('Refresh token for a Google account with access to the AdMob account (scope admob.readonly)'),
});

const configSchema = z.object({
  publisherId: z
    .string()
    .regex(/^pub-\d+$/, 'Looks like pub-1234567890123456')
    .describe('AdMob publisher id: AdMob > Settings > Account information'),
  appId: z
    .string()
    .regex(/^ca-app-pub-\d+~\d+$/, 'Looks like ca-app-pub-1234567890123456~1234567890')
    .optional()
    .describe('Only count this AdMob app (App settings > App ID). Leave empty for every app in the account'),
});

type Credentials = z.infer<typeof credentialsSchema>;

async function accessToken(f: typeof fetch, c: Credentials, signal?: AbortSignal): Promise<string> {
  const res = await f('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', client_id: c.clientId, client_secret: c.clientSecret, refresh_token: c.refreshToken }),
    signal,
  });
  if (!res.ok) throw await readError(res, 'Google OAuth');
  const body = (await res.json()) as { access_token?: string };
  if (!body.access_token) throw new ConnectorError('Google OAuth returned no access token');
  return body.access_token;
}

const ymd = (d: string) => {
  const [year, month, day] = d.split('-').map(Number);
  return { year, month, day };
};

interface StreamItem {
  header?: { localizationSettings?: { currencyCode?: string } };
  row?: {
    dimensionValues?: Record<string, { value?: string }>;
    metricValues?: Record<string, { microsValue?: string | number; integerValue?: string | number }>;
  };
  footer?: unknown;
}

function platformOf(v?: string): Platform {
  const p = (v ?? '').toLowerCase();
  return p === 'ios' ? 'ios' : p === 'android' ? 'android' : 'other';
}

/** Network report stream: header, rows, footer. Earnings are micros of the report currency (USD). Exported for tests. */
export function mapNetworkReport(items: StreamItem[]): MetricPoint[] {
  const currency = items.find((i) => i.header)?.header?.localizationSettings?.currencyCode ?? 'USD';
  if (currency !== 'USD') throw new ConnectorError(`AdMob reported in ${currency}; Orbitry asks for USD`);
  const agg = new Map<string, MetricPoint>();
  for (const { row } of items) {
    if (!row) continue;
    const raw = row.dimensionValues?.DATE?.value ?? '';
    if (!/^\d{8}$/.test(raw)) continue;
    const date = `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`;
    const platform = platformOf(row.dimensionValues?.PLATFORM?.value);
    const country = (row.dimensionValues?.COUNTRY?.value || 'ZZ').toUpperCase();
    const values = {
      ad_revenue: toNumber(row.metricValues?.ESTIMATED_EARNINGS?.microsValue) / 1_000_000,
      ad_impressions: toNumber(row.metricValues?.IMPRESSIONS?.integerValue),
    };
    for (const [metric, value] of Object.entries(values) as ['ad_revenue' | 'ad_impressions', number][]) {
      const key = `${date}|${metric}|${platform}|${country}`;
      const prev = agg.get(key);
      if (prev) prev.value += value;
      else agg.set(key, { date, metric, value, mode: 'set', platform, country, source: 'admob' });
    }
  }
  return [...agg.values()];
}

async function networkReport(f: typeof fetch, token: string, config: z.infer<typeof configSchema>, from: string, to: string, signal?: AbortSignal) {
  const res = await f(`https://admob.googleapis.com/v1/accounts/${config.publisherId}/networkReport:generate`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      reportSpec: {
        dateRange: { startDate: ymd(from), endDate: ymd(to) },
        dimensions: ['DATE', 'PLATFORM', 'COUNTRY'],
        metrics: ['ESTIMATED_EARNINGS', 'IMPRESSIONS'],
        ...(config.appId ? { dimensionFilters: [{ dimension: 'APP', matchesAny: { values: [config.appId] } }] } : {}),
        localizationSettings: { currencyCode: 'USD' },
        maxReportRows: 100000,
      },
    }),
    signal,
  });
  if (res.status === 403) throw new ConnectorError('Google refused access to this AdMob account (403). Check that the refresh token belongs to a user of this publisher id and has the admob.readonly scope.', 403);
  if (!res.ok) throw await readError(res, 'AdMob');
  return (await res.json()) as StreamItem[];
}

export const admob = defineConnector({
  id: 'admob',
  category: 'revenue',
  name: 'AdMob',
  description: 'Estimated ad earnings and impressions per day, platform and country from the AdMob API.',
  docsUrl: 'https://developers.google.com/admob/api/v1/reporting',
  capabilities: ['read:metrics'],
  scope: 'app',
  lookbackDays: 3,
  backfillDays: 30,
  minSyncIntervalMinutes: 60,
  credentialsSchema,
  configSchema,

  async testConnection({ credentials, config, fetch: f, signal }) {
    const token = await accessToken(f, credentials, signal);
    const res = await f(`https://admob.googleapis.com/v1/accounts/${config.publisherId}`, { headers: { authorization: `Bearer ${token}` }, signal });
    if (!res.ok) throw await readError(res, 'AdMob');
  },

  async sync({ credentials, config, range, fetch: f, signal, logger }) {
    const token = await accessToken(f, credentials, signal);
    const metrics: MetricPoint[] = [];
    for (const w of chunkRange(range, 31)) metrics.push(...mapNetworkReport(await networkReport(f, token, config, w.from, w.to, signal)));
    logger.info('admob sync', { points: metrics.length });
    return { metrics };
  },
});

export default admob;
