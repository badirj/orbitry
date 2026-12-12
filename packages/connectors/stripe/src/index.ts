import { ConnectorError, addDays, defineConnector, readError, utcDay, type MetricPoint } from '@orbitry/connector-sdk';
import { z } from 'zod';

const credentialsSchema = z.object({
  secretKey: z
    .string()
    .regex(/^(sk|rk)_(live|test)_/, 'Starts with rk_live_ (restricted key) or sk_live_')
    .describe('A restricted key with read access to Balance: Developers > API keys > Create restricted key'),
});

const configSchema = z.object({
  fxRateToUsd: z.number().positive().optional().describe('Conversion rate from your Stripe settlement currency to USD, when it is not USD'),
});

/** Currencies Stripe counts in whole units, not cents. */
const ZERO_DECIMAL = new Set(['bif', 'clp', 'djf', 'gnf', 'jpy', 'kmf', 'krw', 'mga', 'pyg', 'rwf', 'ugx', 'vnd', 'vuv', 'xaf', 'xof', 'xpf']);

export interface BalanceTransaction {
  id: string;
  amount: number;
  currency: string;
  created: number;
  type: string;
}

/**
 * Charges and payments add revenue and purchases; refunds subtract revenue and count as refunds.
 * Amounts are gross, in the settlement currency. Exported for tests.
 */
export function mapTransactions(txs: BalanceTransaction[], fxRateToUsd?: number): MetricPoint[] {
  const agg = new Map<string, number>();
  const add = (date: string, metric: string, v: number) => agg.set(`${date}|${metric}`, (agg.get(`${date}|${metric}`) ?? 0) + v);
  for (const t of txs) {
    const cur = t.currency.toLowerCase();
    if (cur !== 'usd' && !fxRateToUsd) throw new ConnectorError(`Stripe settles in ${cur.toUpperCase()}. Set fxRateToUsd in the connection config.`);
    const usd = (t.amount / (ZERO_DECIMAL.has(cur) ? 1 : 100)) * (cur === 'usd' ? 1 : fxRateToUsd!);
    const date = utcDay(t.created * 1000);
    if (t.type === 'charge' || t.type === 'payment') {
      add(date, 'purchases', 1);
      add(date, 'revenue', usd);
    } else if (t.type === 'refund' || t.type === 'payment_refund') {
      add(date, 'refunds', 1);
      add(date, 'refund_amount', Math.abs(usd));
      add(date, 'revenue', -Math.abs(usd));
    }
  }
  return [...agg.entries()].map(([k, value]) => {
    const [date, metric] = k.split('|') as [string, MetricPoint['metric']];
    return { date, metric, value: Math.round(value * 100) / 100, mode: 'set', platform: 'web', source: 'stripe' };
  });
}

async function list(f: typeof fetch, key: string, gte: number, lt: number, signal?: AbortSignal): Promise<BalanceTransaction[]> {
  const out: BalanceTransaction[] = [];
  let after: string | undefined;
  for (let page = 0; page < 200; page++) {
    const q = new URLSearchParams({ limit: '100', 'created[gte]': String(gte), 'created[lt]': String(lt) });
    if (after) q.set('starting_after', after);
    const res = await f(`https://api.stripe.com/v1/balance_transactions?${q}`, { headers: { authorization: `Bearer ${key}` }, signal });
    if (res.status === 401) throw new ConnectorError('Stripe rejected the key (401).', 401);
    if (res.status === 403) throw new ConnectorError('This restricted key cannot read Balance. Give it "Balance: Read".', 403);
    if (!res.ok) throw await readError(res, 'Stripe');
    const body = (await res.json()) as { data: BalanceTransaction[]; has_more: boolean };
    out.push(...body.data);
    if (!body.has_more || !body.data.length) return out;
    after = body.data[body.data.length - 1]!.id;
  }
  throw new ConnectorError('Too many Stripe transactions in one sync; shorten the backfill.');
}

const unix = (day: string) => Math.floor(Date.parse(`${day}T00:00:00Z`) / 1000);

export const stripe = defineConnector({
  id: 'stripe',
  category: 'revenue',
  name: 'Stripe',
  description: 'Web payments, refunds and revenue per day from Stripe balance transactions.',
  docsUrl: 'https://docs.stripe.com/api/balance_transactions/list',
  capabilities: ['read:metrics'],
  scope: 'app',
  lookbackDays: 2,
  backfillDays: 30,
  credentialsSchema,
  configSchema,

  async testConnection({ credentials, fetch: f, signal }) {
    const res = await f('https://api.stripe.com/v1/balance_transactions?limit=1', { headers: { authorization: `Bearer ${credentials.secretKey}` }, signal });
    if (res.status === 401) throw new ConnectorError('Stripe rejected the key (401).', 401);
    if (res.status === 403) throw new ConnectorError('This restricted key cannot read Balance. Give it "Balance: Read".', 403);
    if (!res.ok) throw await readError(res, 'Stripe');
  },

  async sync({ credentials, config, range, fetch: f, signal, logger }) {
    const txs = await list(f, credentials.secretKey, unix(range.from), unix(addDays(range.to, 1)), signal);
    const metrics = mapTransactions(txs, config.fxRateToUsd);
    logger.info('stripe sync', { transactions: txs.length, points: metrics.length });
    return { metrics };
  },
});

export default stripe;
