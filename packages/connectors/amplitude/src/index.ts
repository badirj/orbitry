import { ConnectorError, defineConnector, readError, type MetricPoint } from '@orbitry/connector-sdk';
import { z } from 'zod';

const credentialsSchema = z.object({
  apiKey: z.string().min(10).describe('Amplitude project API key'),
  secretKey: z.string().min(10).describe('Amplitude project secret key'),
});

const configSchema = z.object({
  region: z.enum(['us', 'eu']).default('us'),
});

const compact = (d: string) => d.replaceAll('-', '');

/** /api/2/users response: one series of daily values aligned with xValues (YYYY-MM-DD). */
export function mapUsers(body: { data?: { series?: number[][]; xValues?: string[] } }, metric: 'active_users' | 'new_users'): MetricPoint[] {
  const days = body.data?.xValues ?? [];
  const values = body.data?.series?.[0] ?? [];
  return days.flatMap((date, i) =>
    /^\d{4}-\d{2}-\d{2}$/.test(date) && values[i] !== undefined ? [{ date, metric, value: values[i]!, mode: 'set' as const, source: 'amplitude' }] : [],
  );
}

async function users(f: typeof fetch, c: z.infer<typeof credentialsSchema>, region: 'us' | 'eu', m: 'active' | 'new', from: string, to: string, signal?: AbortSignal) {
  const host = region === 'eu' ? 'https://analytics.eu.amplitude.com' : 'https://amplitude.com';
  const url = `${host}/api/2/users?start=${compact(from)}&end=${compact(to)}&m=${m}&i=1`;
  const res = await f(url, { headers: { Authorization: `Basic ${Buffer.from(`${c.apiKey}:${c.secretKey}`).toString('base64')}` }, signal });
  if (res.status === 401 || res.status === 403) throw new ConnectorError(`Amplitude rejected the API/secret key (${res.status}). Check the region too.`, res.status);
  if (res.status === 429) throw new ConnectorError('Amplitude rate limit reached; the next sync will retry', 429);
  if (!res.ok) throw await readError(res, 'Amplitude');
  return (await res.json()) as { data?: { series?: number[][]; xValues?: string[] } };
}

export const amplitude = defineConnector({
  id: 'amplitude',
  category: 'analytics',
  name: 'Amplitude',
  description: 'Daily active and new users from the Amplitude Dashboard REST API.',
  docsUrl: 'https://amplitude.com/docs/apis/analytics/dashboard-rest',
  capabilities: ['read:metrics'],
  scope: 'app',
  lookbackDays: 2,
  backfillDays: 30,
  minSyncIntervalMinutes: 120,
  credentialsSchema,
  configSchema,

  async testConnection({ credentials, config, fetch: f, signal }) {
    const day = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    await users(f, credentials, config.region, 'active', day, day, signal);
  },

  async sync({ credentials, config, range, fetch: f, signal }) {
    const active = await users(f, credentials, config.region, 'active', range.from, range.to, signal);
    const fresh = await users(f, credentials, config.region, 'new', range.from, range.to, signal);
    return { metrics: [...mapUsers(active, 'active_users'), ...mapUsers(fresh, 'new_users')] };
  },
});

export default amplitude;
