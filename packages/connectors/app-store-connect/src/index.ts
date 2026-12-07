import { gunzipSync } from 'node:zlib';
import {
  ConnectorError,
  defineConnector,
  eachDay,
  parseDelimited,
  readError,
  signJwt,
  toNumber,
  type MetricPoint,
} from '@orbitry/connector-sdk';
import { z } from 'zod';

const API = 'https://api.appstoreconnect.apple.com/v1';

const credentialsSchema = z.object({
  issuerId: z.string().min(10).describe('Issuer id from Users and Access > Integrations > App Store Connect API'),
  keyId: z.string().min(5).describe('Key id of the API key (Sales and Reports role is enough)'),
  privateKey: z.string().min(50).describe('Contents of the AuthKey_XXXX.p8 file'),
});

const configSchema = z.object({
  vendorNumber: z.string().regex(/^\d+$/).describe('Vendor number shown in Payments and Financial Reports'),
  appleId: z.string().regex(/^\d+$/).describe('Apple ID of the app (numeric, in App Information)'),
});

/** First-time downloads per Apple's product type identifiers (iPhone/universal, universal, iPad, Mac). */
export const FIRST_TIME = new Set(['1', '1F', '1T', 'F1']);
export const REDOWNLOAD = new Set(['3', '3F', '3T', 'F3']);

export function ascToken(c: z.infer<typeof credentialsSchema>, now = Math.floor(Date.now() / 1000)): string {
  return signJwt({
    alg: 'ES256',
    privateKey: c.privateKey,
    header: { kid: c.keyId },
    // Apple rejects tokens that live longer than 20 minutes.
    payload: { iss: c.issuerId, iat: now, exp: now + 15 * 60, aud: 'appstoreconnect-v1' },
  });
}

/** MM/DD/YYYY -> YYYY-MM-DD */
function isoDate(us: string): string | null {
  const m = us.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[1]}-${m[2]}` : /^\d{4}-\d{2}-\d{2}$/.test(us) ? us : null;
}

/** Map one day's Summary Sales report (TSV) to installs and redownloads per country. Exported for tests. */
export function mapSalesReport(tsv: string, appleId: string, fallbackDate: string): MetricPoint[] {
  const agg = new Map<string, MetricPoint>();
  for (const r of parseDelimited(tsv, '\t')) {
    if (r['Apple Identifier'] !== appleId) continue;
    const type = r['Product Type Identifier'] ?? '';
    const metric = FIRST_TIME.has(type) ? 'installs' : REDOWNLOAD.has(type) ? 'redownloads' : null;
    if (!metric) continue;
    const date = isoDate(r['Begin Date'] ?? '') ?? fallbackDate;
    const country = /^[A-Z]{2}$/i.test(r['Country Code'] ?? '') ? r['Country Code']!.toUpperCase() : 'ZZ';
    const key = `${date}|${country}|${metric}`;
    const prev = agg.get(key);
    const units = toNumber(r.Units);
    agg.set(key, {
      date,
      metric,
      value: (prev?.value ?? 0) + units,
      mode: 'set',
      platform: 'ios',
      country,
      source: 'app-store-connect',
    });
  }
  return [...agg.values()];
}

async function fetchDay(
  f: typeof fetch,
  token: string,
  vendorNumber: string,
  date: string,
  signal?: AbortSignal,
): Promise<string | null> {
  const url = new URL(`${API}/salesReports`);
  url.searchParams.set('filter[frequency]', 'DAILY');
  url.searchParams.set('filter[reportType]', 'SALES');
  url.searchParams.set('filter[reportSubType]', 'SUMMARY');
  url.searchParams.set('filter[vendorNumber]', vendorNumber);
  url.searchParams.set('filter[reportDate]', date);
  url.searchParams.set('filter[version]', '1_1');
  const res = await f(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/a-gzip' }, signal });
  // 404: no sales that day, or the report is not published yet (daily reports land the next day).
  if (res.status === 404) return null;
  if (res.status === 401) throw new ConnectorError('App Store Connect rejected the API key (401). Check issuer id, key id and the .p8 contents.', 401);
  if (res.status === 403) throw new ConnectorError('The API key lacks the Sales and Reports role (403).', 403);
  if (!res.ok) throw await readError(res, 'App Store Connect');
  const bytes = new Uint8Array(await res.arrayBuffer());
  const isGzip = bytes[0] === 0x1f && bytes[1] === 0x8b;
  return (isGzip ? gunzipSync(bytes) : Buffer.from(bytes)).toString('utf8');
}

export const appStoreConnect = defineConnector({
  id: 'app-store-connect',
  name: 'App Store Connect',
  description: 'Daily first-time downloads and redownloads per country from App Store Sales reports.',
  docsUrl: 'https://developer.apple.com/documentation/appstoreconnectapi/download-sales-and-trends-reports',
  capabilities: ['read:metrics'],
  scope: 'app',
  // Daily reports are published once a day, usually the next morning (Pacific time).
  lookbackDays: 4,
  backfillDays: 30,
  minSyncIntervalMinutes: 360,
  credentialsSchema,
  configSchema,

  async testConnection({ credentials, config, fetch: f, signal }) {
    const day = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
    await fetchDay(f, ascToken(credentials), config.vendorNumber, day, signal);
  },

  async sync({ credentials, config, range, fetch: f, signal, logger }) {
    const metrics: MetricPoint[] = [];
    let missing = 0;
    let token = ascToken(credentials);
    let issued = Date.now();
    for (const day of eachDay(range)) {
      if (Date.now() - issued > 10 * 60_000) {
        token = ascToken(credentials);
        issued = Date.now();
      }
      const tsv = await fetchDay(f, token, config.vendorNumber, day, signal);
      if (tsv === null) {
        missing++;
        continue;
      }
      metrics.push(...mapSalesReport(tsv, config.appleId, day));
    }
    logger.info('app-store-connect sync', { days: eachDay(range).length, missing, points: metrics.length });
    return { metrics };
  },
});

export default appStoreConnect;
