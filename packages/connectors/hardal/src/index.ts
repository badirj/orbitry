import { ConnectorError, chunkRange, defineConnector, readError, toNumber, type MetricPoint } from '@orbitry/connector-sdk';
import { z } from 'zod';

const credentialsSchema = z.object({
  apiKey: z.string().min(16).describe('Organization API key: app.hardal.ai > Manage > Connections > API Keys (Owner or Admin)'),
});

const configSchema = z.object({
  tenantId: z.string().uuid('Tenant ids are UUIDs').describe('Tenant to read. Leave the key limited to this tenant'),
  sourceId: z.string().uuid().optional().describe('Only read one collection source (for example the app). Leave empty for all sources'),
  includeCommerce: z.boolean().default(true).describe('Also read orders and revenue from the Commerce report'),
  fxRateToUsd: z.number().positive().optional().describe('Conversion rate from the report currency to USD, when it is not USD'),
});
type Config = z.infer<typeof configSchema>;

const API = 'https://api.hardal.ai';

interface Envelope<T> {
  success?: boolean;
  data?: T;
  error?: { code?: string; message?: string };
}

async function get<T>(f: typeof fetch, key: string, path: string, params: Record<string, string>, signal?: AbortSignal): Promise<T> {
  const url = new URL(`${API}${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await f(url, { headers: { authorization: `Bearer ${key}`, accept: 'application/json' }, signal });
  let body: Envelope<T> | null = null;
  try {
    body = (await res.clone().json()) as Envelope<T>;
  } catch {
    /* not JSON */
  }
  if (res.status === 429) throw new ConnectorError('Hardal rate limit reached; the next sync will retry.', 429);
  if (res.status === 401 || body?.error?.code === 'invalid-credential' || body?.error?.code === 'credential-expired' || body?.error?.code === 'credential-revoked') {
    throw new ConnectorError(`Hardal rejected the API key${body?.error?.code ? ` (${body.error.code})` : ''}. Create a new key under Manage > Connections > API Keys.`, 401);
  }
  if (body?.error?.code === 'tenant-not-granted') throw new ConnectorError('This API key cannot read that tenant. Edit the key and add the tenant.', 403);
  if (!res.ok || body?.success === false) {
    if (body?.error?.message) throw new ConnectorError(`Hardal: ${body.error.message}`, res.status);
    throw await readError(res, 'Hardal');
  }
  return (body?.data ?? ({} as T)) as T;
}

const range = (config: Config, from: string, to: string) => ({
  tenantId: config.tenantId,
  ...(config.sourceId ? { sourceId: config.sourceId } : {}),
  timeframe: 'custom',
  startDate: from,
  endDate: to,
  timezone: 'UTC',
});

/** Overview time series with interval=day: sessions per day. Exported for tests. */
export function mapOverview(data: { timeSeries?: { date?: string; sessions?: number }[] }): MetricPoint[] {
  return (data.timeSeries ?? [])
    .map((t) => ({ date: (t.date ?? '').slice(0, 10), value: toNumber(t.sessions) }))
    .filter((t) => /^\d{4}-\d{2}-\d{2}$/.test(t.date))
    .map((t) => ({ date: t.date, metric: 'sessions' as const, value: t.value, mode: 'set' as const, source: 'hardal' }));
}

/** Commerce breakdown rows (daily, per channel): summed into orders and revenue per day. Exported for tests. */
export function mapCommerce(data: unknown, usd: number): MetricPoint[] {
  // The rows sit under the first array of objects with an "orders" field.
  const rows = findRows(data);
  const agg = new Map<string, { orders: number; revenue: number }>();
  for (const r of rows) {
    const date = String(r.date ?? '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const a = agg.get(date) ?? { orders: 0, revenue: 0 };
    a.orders += toNumber(r.orders);
    a.revenue += toNumber(r.revenue);
    agg.set(date, a);
  }
  return [...agg.entries()].flatMap(([date, a]) => [
    { date, metric: 'purchases' as const, value: a.orders, mode: 'set' as const, source: 'hardal' },
    { date, metric: 'revenue' as const, value: Math.round(a.revenue * usd * 100) / 100, mode: 'set' as const, source: 'hardal' },
  ]);
}

function findRows(v: unknown, depth = 0): Record<string, unknown>[] {
  if (depth > 3 || !v || typeof v !== 'object') return [];
  if (Array.isArray(v)) return v.length && typeof v[0] === 'object' && v[0] && 'orders' in v[0] ? (v as Record<string, unknown>[]) : [];
  for (const child of Object.values(v)) {
    const found = findRows(child, depth + 1);
    if (found.length) return found;
  }
  return [];
}

export const hardal = defineConnector({
  id: 'hardal',
  category: 'analytics',
  name: 'Hardal',
  description: 'Sessions, orders and revenue per day from Hardal server-side analytics (Analytics API).',
  docsUrl: 'https://docs.usehardal.com/api-reference/use-analytics-api',
  capabilities: ['read:metrics'],
  scope: 'app',
  lookbackDays: 2,
  backfillDays: 30,
  minSyncIntervalMinutes: 60,
  credentialsSchema,
  configSchema,

  async testConnection({ credentials, config, fetch: f, signal }) {
    const access = await get<{ tenants?: { id: string }[] }>(f, credentials.apiKey, '/v1/workspace/access', {}, signal);
    if (access.tenants && !access.tenants.some((t) => t.id === config.tenantId)) {
      throw new ConnectorError('This API key cannot read that tenant. Edit the key and add the tenant.', 403);
    }
  },

  async sync({ credentials, config, range: r, fetch: f, signal, logger }) {
    const metrics: MetricPoint[] = [];
    for (const w of chunkRange(r, 31)) {
      const ov = await get<{ timeSeries?: { date?: string; sessions?: number }[] }>(f, credentials.apiKey, '/v1/reports/overview', { ...range(config, w.from, w.to), interval: 'day' }, signal);
      metrics.push(...mapOverview(ov));
      if (config.includeCommerce) {
        const com = await get<{ currency?: string }>(f, credentials.apiKey, '/v1/reports/commerce/breakdown', { ...range(config, w.from, w.to), groupBy: 'channel', dailyBreakdown: 'true' }, signal);
        const currency = (com.currency ?? 'USD').toUpperCase();
        if (currency !== 'USD' && !config.fxRateToUsd) throw new ConnectorError(`Hardal reports revenue in ${currency}. Set fxRateToUsd in the connection config.`);
        metrics.push(...mapCommerce(com, currency === 'USD' ? 1 : config.fxRateToUsd!));
      }
    }
    logger.info('hardal sync', { points: metrics.length });
    return { metrics };
  },
});

export default hardal;
