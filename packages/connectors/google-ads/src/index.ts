import {
  ConnectorError,
  cents,
  defineConnector,
  readError,
  toNumber,
  usdMultiplier,
  type CampaignRecord,
  type MetricPoint,
} from '@orbitry/connector-sdk';
import { z } from 'zod';

/**
 * Google Ads API over REST. Since 9 Sep 2026 access is granted to the Google Cloud project
 * behind the OAuth client; the developer-token header is no longer required.
 */
export const DEFAULT_API_VERSION = 'v26';

const credentialsSchema = z.object({
  clientId: z.string().min(10).describe('OAuth client id of your Google Cloud project'),
  clientSecret: z.string().min(5).describe('OAuth client secret'),
  refreshToken: z.string().min(10).describe('Refresh token with the https://www.googleapis.com/auth/adwords scope'),
  developerToken: z
    .string()
    .optional()
    .describe('Only for legacy setups; Google no longer requires it'),
});

const customerId = z
  .string()
  .transform((v) => v.replace(/-/g, ''))
  .pipe(z.string().regex(/^\d{10}$/, 'Customer id has 10 digits, e.g. 123-456-7890'));

const configSchema = z.object({
  customerId: customerId.describe('Google Ads customer id, e.g. 123-456-7890'),
  loginCustomerId: customerId.optional().describe('Manager (MCC) account id, when access goes through one'),
  apiVersion: z.string().regex(/^v\d+$/).default(DEFAULT_API_VERSION).describe('Google Ads API version'),
  fxRateToUsd: z.number().positive().optional().describe('Conversion rate from the account currency to USD'),
  installConversionCategories: z
    .array(z.string())
    .default(['DOWNLOAD'])
    .describe('Conversion action categories counted as installs'),
});

type Credentials = z.infer<typeof credentialsSchema>;
type Config = z.infer<typeof configSchema>;

interface Row {
  segments?: { date?: string; conversionActionCategory?: string };
  campaign?: { id?: string; name?: string; status?: string; advertisingChannelType?: string };
  campaignBudget?: { amountMicros?: string; resourceName?: string; explicitlyShared?: boolean };
  customer?: { currencyCode?: string };
  metrics?: { costMicros?: string; impressions?: string; clicks?: string; conversions?: number | string };
}

export async function accessToken(f: typeof fetch, c: Credentials, signal?: AbortSignal): Promise<string> {
  const res = await f('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: c.clientId,
      client_secret: c.clientSecret,
      refresh_token: c.refreshToken,
    }),
    signal,
  });
  if (!res.ok) throw await readError(res, 'Google OAuth');
  const body = (await res.json()) as { access_token?: string };
  if (!body.access_token) throw new ConnectorError('Google OAuth returned no access token');
  return body.access_token;
}

class AdsClient {
  constructor(
    private readonly f: typeof fetch,
    private readonly token: string,
    private readonly creds: Credentials,
    private readonly config: Config,
    private readonly signal?: AbortSignal,
  ) {}

  async mutate(resource: 'campaigns' | 'campaignBudgets', operations: unknown[]): Promise<unknown> {
    const res = await this.f(
      `https://googleads.googleapis.com/${this.config.apiVersion}/customers/${this.config.customerId}/${resource}:mutate`,
      { method: 'POST', headers: this.headers(), body: JSON.stringify({ operations }), signal: this.signal },
    );
    if (!res.ok) throw await adsError(res);
    return res.json();
  }

  private headers(): Record<string, string> {
    const headers: Record<string, string> = { Authorization: `Bearer ${this.token}`, 'content-type': 'application/json' };
    if (this.config.loginCustomerId) headers['login-customer-id'] = this.config.loginCustomerId;
    if (this.creds.developerToken) headers['developer-token'] = this.creds.developerToken;
    return headers;
  }

  /** searchStream returns an array of batches, each with `results`. */
  async query(gaql: string): Promise<Row[]> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.token}`,
      'content-type': 'application/json',
    };
    if (this.config.loginCustomerId) headers['login-customer-id'] = this.config.loginCustomerId;
    if (this.creds.developerToken) headers['developer-token'] = this.creds.developerToken;
    const res = await this.f(
      `https://googleads.googleapis.com/${this.config.apiVersion}/customers/${this.config.customerId}/googleAds:searchStream`,
      { method: 'POST', headers, body: JSON.stringify({ query: gaql }), signal: this.signal },
    );
    if (!res.ok) throw await adsError(res);
    const batches = (await res.json()) as { results?: Row[] }[] | { results?: Row[] };
    return (Array.isArray(batches) ? batches : [batches]).flatMap((b) => b.results ?? []);
  }
}

async function adsError(res: Response): Promise<ConnectorError> {
  const text = await res.text().catch(() => '');
  try {
    const body = JSON.parse(text);
    const e = (Array.isArray(body) ? body[0] : body)?.error;
    const detail = e?.details?.[0]?.errors?.[0];
    const code = detail?.errorCode ? Object.values(detail.errorCode)[0] : e?.status;
    let hint = '';
    if (res.status === 401) hint = ' Refresh token revoked or expired; reconnect.';
    if (code === 'USER_PERMISSION_DENIED') hint = ' Set loginCustomerId to the manager account that has access.';
    if (code === 'DEVELOPER_TOKEN_PROHIBITED' || code === 'DEVELOPER_TOKEN_NOT_APPROVED')
      hint = ' Your Cloud project lacks Google Ads API access; request it in the Google Ads API Center.';
    return new ConnectorError(`Google Ads API ${res.status} ${code ?? ''}: ${detail?.message ?? e?.message ?? text.slice(0, 200)}.${hint}`, res.status);
  } catch {
    return new ConnectorError(`Google Ads API ${res.status}: ${text.slice(0, 200)}`, res.status);
  }
}

const micros = (v?: string) => toNumber(v) / 1_000_000;

export function mapPerformance(rows: Row[], installRows: Row[], rate: number): MetricPoint[] {
  const out: MetricPoint[] = [];
  const base = (r: Row) => ({
    date: r.segments!.date!,
    mode: 'set' as const,
    source: 'google-ads',
    campaignId: r.campaign?.id ?? '',
  });
  for (const r of rows) {
    if (!r.segments?.date) continue;
    out.push({ ...base(r), metric: 'spend', value: cents(micros(r.metrics?.costMicros) * rate) });
    out.push({ ...base(r), metric: 'impressions', value: toNumber(r.metrics?.impressions) });
    out.push({ ...base(r), metric: 'clicks', value: toNumber(r.metrics?.clicks) });
  }
  // Installs come segmented by conversion category: sum categories per campaign-day.
  const installs = new Map<string, MetricPoint>();
  for (const r of installRows) {
    if (!r.segments?.date) continue;
    const p = { ...base(r), metric: 'ad_installs' as const, value: toNumber(r.metrics?.conversions) };
    const k = `${p.date}|${p.campaignId}`;
    const prev = installs.get(k);
    installs.set(k, prev ? { ...prev, value: prev.value + p.value } : p);
  }
  // Campaign-days with spend but no install rows still get an explicit 0, so re-syncs overwrite.
  for (const r of rows) {
    if (!r.segments?.date) continue;
    const k = `${r.segments.date}|${r.campaign?.id ?? ''}`;
    if (!installs.has(k)) installs.set(k, { ...base(r), metric: 'ad_installs', value: 0 });
  }
  return [...out, ...installs.values()];
}

export function mapCampaign(r: Row, rate: number): CampaignRecord {
  const status = r.campaign?.status;
  return {
    externalId: r.campaign!.id!,
    name: r.campaign?.name ?? r.campaign!.id!,
    status: status === 'ENABLED' ? 'active' : status === 'PAUSED' ? 'paused' : status === 'REMOVED' ? 'deleted' : 'other',
    rawStatus: status,
    objective: r.campaign?.advertisingChannelType,
    dailyBudget: r.campaignBudget?.amountMicros ? cents(micros(r.campaignBudget.amountMicros) * rate) : null,
    lifetimeBudget: null,
  };
}

const quote = (s: string) => `'${s.replace(/'/g, '')}'`;

export const googleAds = defineConnector({
  id: 'google-ads',
  category: 'ads',
  name: 'Google Ads',
  description: 'Daily cost, impressions, clicks and app installs per campaign (App campaigns included), plus campaign status and budgets.',
  docsUrl: 'https://developers.google.com/google-ads/api/docs/start',
  capabilities: ['read:metrics', 'read:campaigns', 'write:campaigns'],
  scope: 'app',
  lookbackDays: 7,
  backfillDays: 30,
  credentialsSchema,
  configSchema,

  campaignActions: {
    async setStatus({ credentials, config, fetch: f, signal }, { campaignId, status }) {
      const client = new AdsClient(f, await accessToken(f, credentials, signal), credentials, config, signal);
      await client.mutate('campaigns', [
        {
          update: { resourceName: `customers/${config.customerId}/campaigns/${campaignId}`, status: status === 'active' ? 'ENABLED' : 'PAUSED' },
          updateMask: 'status',
        },
      ]);
    },
    async setDailyBudget({ credentials, config, fetch: f, signal }, { campaignId, dailyBudgetUsd }) {
      const client = new AdsClient(f, await accessToken(f, credentials, signal), credentials, config, signal);
      if (!/^\d+$/.test(campaignId)) throw new ConnectorError('Invalid campaign id', 400);
      const [row] = await client.query(
        `SELECT customer.currency_code, campaign_budget.resource_name, campaign_budget.explicitly_shared FROM campaign WHERE campaign.id = ${campaignId}`,
      );
      if (!row?.campaignBudget?.resourceName) throw new ConnectorError(`Campaign ${campaignId} not found`, 404);
      if (row.campaignBudget.explicitlyShared) {
        throw new ConnectorError('This campaign uses a shared budget; change it in Google Ads so other campaigns are not affected.', 400);
      }
      const rate = usdMultiplier(row.customer?.currencyCode, config.fxRateToUsd, `Google Ads account ${config.customerId}`);
      const local = Math.round((dailyBudgetUsd / rate) * 100) / 100;
      await client.mutate('campaignBudgets', [
        { update: { resourceName: row.campaignBudget.resourceName, amountMicros: String(Math.round(local * 1_000_000)) }, updateMask: 'amount_micros' },
      ]);
      return { dailyBudgetUsd: cents(local * rate), localAmount: local, currency: row.customer?.currencyCode ?? 'USD' };
    },
  },

  async testConnection({ credentials, config, fetch: f, signal }) {
    const client = new AdsClient(f, await accessToken(f, credentials, signal), credentials, config, signal);
    const [row] = await client.query('SELECT customer.currency_code FROM customer LIMIT 1');
    usdMultiplier(row?.customer?.currencyCode, config.fxRateToUsd, `Google Ads account ${config.customerId}`);
  },

  async sync({ credentials, config, range, fetch: f, signal, logger }) {
    const client = new AdsClient(f, await accessToken(f, credentials, signal), credentials, config, signal);
    const [cust] = await client.query('SELECT customer.currency_code FROM customer LIMIT 1');
    const rate = usdMultiplier(cust?.customer?.currencyCode, config.fxRateToUsd, `Google Ads account ${config.customerId}`);
    const between = `segments.date BETWEEN ${quote(range.from)} AND ${quote(range.to)}`;

    const perf = await client.query(
      `SELECT segments.date, campaign.id, metrics.cost_micros, metrics.impressions, metrics.clicks FROM campaign WHERE ${between}`,
    );
    const categories = config.installConversionCategories.map(quote).join(', ');
    const installs = await client.query(
      `SELECT segments.date, campaign.id, segments.conversion_action_category, metrics.conversions FROM campaign WHERE ${between} AND segments.conversion_action_category IN (${categories})`,
    );
    const campaigns = await client.query(
      `SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type, campaign_budget.amount_micros FROM campaign WHERE campaign.status != 'REMOVED'`,
    );

    logger.info('google-ads sync', { customer: config.customerId, rows: perf.length, campaigns: campaigns.length });
    return {
      metrics: mapPerformance(perf, installs, rate),
      campaigns: campaigns.filter((r) => r.campaign?.id).map((r) => mapCampaign(r, rate)),
    };
  },
});

export default googleAds;
