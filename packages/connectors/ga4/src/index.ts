import { ConnectorError, defineConnector, readError, signJwt, toNumber, type MetricPoint } from '@orbitry/connector-sdk';
import { z } from 'zod';

const credentialsSchema = z.object({
  serviceAccountJson: z.string().min(50).describe('Service account JSON key; add its email as a Viewer on the GA4 property'),
});

const configSchema = z.object({
  propertyId: z.string().regex(/^\d+$/).describe('GA4 property id (numeric, Admin > Property details). Firebase apps report into a GA4 property'),
  streamFilter: z.string().max(200).optional().describe('Optional exact streamName to keep only this app\'s data stream'),
});

async function accessToken(f: typeof fetch, json: string, signal?: AbortSignal) {
  let sa: { client_email?: string; private_key?: string };
  try {
    sa = JSON.parse(json);
  } catch {
    throw new ConnectorError('serviceAccountJson is not valid JSON', 400);
  }
  if (!sa.client_email || !sa.private_key) throw new ConnectorError('serviceAccountJson must contain client_email and private_key', 400);
  const now = Math.floor(Date.now() / 1000);
  const assertion = signJwt({
    alg: 'RS256',
    privateKey: sa.private_key,
    payload: { iss: sa.client_email, scope: 'https://www.googleapis.com/auth/analytics.readonly', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 },
  });
  const res = await f('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    signal,
  });
  if (!res.ok) throw await readError(res, 'Google OAuth');
  return ((await res.json()) as { access_token: string }).access_token;
}

interface ReportRow {
  dimensionValues: { value: string }[];
  metricValues: { value: string }[];
}

const METRIC_ORDER = ['active_users', 'new_users', 'sessions'] as const;

/** runReport rows (date, platform, countryId) -> points. Exported for tests. */
export function mapReport(rows: ReportRow[]): MetricPoint[] {
  const out: MetricPoint[] = [];
  for (const r of rows) {
    const [d, plat, country] = r.dimensionValues.map((x) => x.value);
    if (!d || !/^\d{8}$/.test(d)) continue;
    const date = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
    const p = (plat ?? '').toLowerCase();
    const base = {
      date,
      mode: 'set' as const,
      platform: (p === 'ios' ? 'ios' : p === 'android' ? 'android' : 'all') as MetricPoint['platform'],
      country: /^[A-Z]{2}$/.test(country ?? '') ? country! : 'ZZ',
      source: 'ga4',
    };
    METRIC_ORDER.forEach((metric, i) => out.push({ ...base, metric, value: toNumber(r.metricValues[i]?.value) }));
  }
  // Web traffic goes to platform "all"; several web rows for one day/country must not overwrite each other.
  const agg = new Map<string, MetricPoint>();
  for (const pt of out) {
    const k = [pt.date, pt.platform, pt.country, pt.metric].join('|');
    const prev = agg.get(k);
    agg.set(k, prev ? { ...prev, value: prev.value + pt.value } : pt);
  }
  return [...agg.values()];
}

export const ga4 = defineConnector({
  id: 'ga4',
  category: 'analytics',
  name: 'Google Analytics 4 / Firebase',
  description: 'Daily active users, new users and sessions per platform and country from the GA4 Data API.',
  docsUrl: 'https://developers.google.com/analytics/devguides/reporting/data/v1',
  capabilities: ['read:metrics'],
  scope: 'app',
  lookbackDays: 3,
  backfillDays: 30,
  minSyncIntervalMinutes: 120,
  credentialsSchema,
  configSchema,

  async testConnection({ credentials, config, fetch: f, signal }) {
    const token = await accessToken(f, credentials.serviceAccountJson, signal);
    const res = await f(`https://analyticsdata.googleapis.com/v1beta/properties/${config.propertyId}/metadata`, { headers: { Authorization: `Bearer ${token}` }, signal });
    if (res.status === 403) throw new ConnectorError('The service account has no access to this GA4 property (add it as Viewer)', 403);
    if (!res.ok) throw await readError(res, 'GA4');
  },

  async sync({ credentials, config, range, fetch: f, signal }) {
    const token = await accessToken(f, credentials.serviceAccountJson, signal);
    const rows: ReportRow[] = [];
    for (let offset = 0; offset < 500_000; offset += 100_000) {
      const res = await f(`https://analyticsdata.googleapis.com/v1beta/properties/${config.propertyId}:runReport`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          dateRanges: [{ startDate: range.from, endDate: range.to }],
          dimensions: [{ name: 'date' }, { name: 'platform' }, { name: 'countryId' }],
          metrics: [{ name: 'activeUsers' }, { name: 'newUsers' }, { name: 'sessions' }],
          dimensionFilter: config.streamFilter
            ? { filter: { fieldName: 'streamName', stringFilter: { matchType: 'EXACT', value: config.streamFilter } } }
            : undefined,
          limit: 100_000,
          offset,
        }),
        signal,
      });
      if (!res.ok) throw await readError(res, 'GA4 runReport');
      const body = (await res.json()) as { rows?: ReportRow[]; rowCount?: number };
      rows.push(...(body.rows ?? []));
      if (rows.length >= (body.rowCount ?? 0)) break;
    }
    return { metrics: mapReport(rows) };
  },
});

export default ga4;
