import {
  ConnectorError,
  cents,
  chunkRange,
  defineConnector,
  toNumber,
  usdMultiplier,
  type CampaignRecord,
  type MetricPoint,
} from '@orbitry/connector-sdk';
import { z } from 'zod';

const API = 'https://business-api.tiktok.com/open_api/v1.3';

const credentialsSchema = z.object({
  accessToken: z.string().min(10).describe('Long-term access token of your TikTok for Business developer app'),
});

const configSchema = z.object({
  advertiserId: z.string().regex(/^\d+$/).describe('Advertiser id (ad account id) in TikTok Ads Manager'),
  fxRateToUsd: z.number().positive().optional().describe('Conversion rate from the advertiser currency to USD'),
  installMetric: z
    .string()
    .default('app_install')
    .describe('Report metric counted as installs (check your report columns if installs stay at 0)'),
});

type Config = z.infer<typeof configSchema>;

interface Envelope<T> {
  code: number;
  message?: string;
  request_id?: string;
  data?: T;
}

class TikTokClient {
  constructor(
    private readonly f: typeof fetch,
    private readonly token: string,
    private readonly signal?: AbortSignal,
  ) {}

  async get<T>(path: string, params: Record<string, string | number | string[]>): Promise<T> {
    const url = new URL(`${API}${path}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, Array.isArray(v) ? JSON.stringify(v) : String(v));
    const res = await this.f(url, { headers: { 'Access-Token': this.token }, signal: this.signal });
    const body = (await res.json().catch(() => null)) as Envelope<T> | null;
    if (!res.ok || !body || body.code !== 0) {
      const code = body?.code;
      const hint =
        code === 40100 || code === 40105
          ? ' Access token invalid or expired.'
          : code === 40001 || code === 40002
            ? ' The token has no access to this advertiser.'
            : code === 40016 || code === 51021
              ? ' Rate limited; will retry on the next sync.'
              : '';
      throw new ConnectorError(
        `TikTok API ${code ?? res.status}: ${body?.message ?? 'request failed'}${hint}${body?.request_id ? ` (request_id ${body.request_id})` : ''}`,
        res.ok ? 400 : res.status,
      );
    }
    return body.data as T;
  }

  async post<T>(path: string, payload: Record<string, unknown>): Promise<T> {
    const res = await this.f(`${API}${path}`, {
      method: 'POST',
      headers: { 'Access-Token': this.token, 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: this.signal,
    });
    const body = (await res.json().catch(() => null)) as Envelope<T> | null;
    if (!res.ok || !body || body.code !== 0) {
      throw new ConnectorError(`TikTok API ${body?.code ?? res.status}: ${body?.message ?? 'request failed'}`, res.ok ? 400 : res.status);
    }
    return body.data as T;
  }
}

interface ReportRow {
  dimensions: { campaign_id?: string; stat_time_day?: string };
  metrics: Record<string, string>;
}

export function mapReport(rows: ReportRow[], rate: number, installMetric: string): MetricPoint[] {
  const out: MetricPoint[] = [];
  for (const r of rows) {
    const date = r.dimensions.stat_time_day?.slice(0, 10);
    if (!date) continue;
    const base = { date, mode: 'set' as const, source: 'tiktok-ads', campaignId: String(r.dimensions.campaign_id ?? '') };
    out.push({ ...base, metric: 'spend', value: cents(toNumber(r.metrics.spend) * rate) });
    out.push({ ...base, metric: 'impressions', value: toNumber(r.metrics.impressions) });
    out.push({ ...base, metric: 'clicks', value: toNumber(r.metrics.clicks) });
    out.push({ ...base, metric: 'ad_installs', value: toNumber(r.metrics[installMetric]) });
  }
  return out;
}

interface CampaignRow {
  campaign_id: string;
  campaign_name: string;
  operation_status?: string;
  secondary_status?: string;
  objective_type?: string;
  budget?: number | string;
  budget_mode?: string;
}

export function mapCampaign(c: CampaignRow, rate: number): CampaignRecord {
  const op = c.operation_status ?? '';
  const sec = c.secondary_status ?? '';
  const status: CampaignRecord['status'] = sec.includes('DELETE')
    ? 'deleted'
    : op === 'ENABLE'
      ? 'active'
      : op === 'DISABLE'
        ? 'paused'
        : 'other';
  const budget = toNumber(c.budget);
  return {
    externalId: String(c.campaign_id),
    name: c.campaign_name,
    status,
    rawStatus: sec || op || undefined,
    objective: c.objective_type,
    // TikTok budgets are in whole currency units.
    dailyBudget: c.budget_mode === 'BUDGET_MODE_DAY' && budget > 0 ? cents(budget * rate) : null,
    lifetimeBudget: c.budget_mode === 'BUDGET_MODE_TOTAL' && budget > 0 ? cents(budget * rate) : null,
  };
}

async function currencyRate(client: TikTokClient, config: Config): Promise<number> {
  const info = await client.get<{ list?: { currency?: string }[] }>('/advertiser/info/', {
    advertiser_ids: [config.advertiserId],
    fields: ['currency', 'name', 'timezone'],
  });
  return usdMultiplier(info.list?.[0]?.currency, config.fxRateToUsd, `TikTok advertiser ${config.advertiserId}`);
}

export const tiktokAds = defineConnector({
  id: 'tiktok-ads',
  category: 'ads',
  name: 'TikTok Ads',
  description: 'Daily spend, impressions, clicks and app installs per campaign from the TikTok Business API, plus campaign status and budgets.',
  docsUrl: 'https://business-api.tiktok.com/portal/docs',
  capabilities: ['read:metrics', 'read:campaigns', 'write:campaigns'],
  scope: 'app',
  lookbackDays: 7,
  backfillDays: 30,
  credentialsSchema,
  configSchema,

  campaignActions: {
    async setStatus({ credentials, config, fetch: f, signal }, { campaignId, status }) {
      await new TikTokClient(f, credentials.accessToken, signal).post('/campaign/status/update/', {
        advertiser_id: config.advertiserId,
        campaign_ids: [campaignId],
        operation_status: status === 'active' ? 'ENABLE' : 'DISABLE',
      });
    },
    async setDailyBudget({ credentials, config, fetch: f, signal }, { campaignId, dailyBudgetUsd }) {
      const client = new TikTokClient(f, credentials.accessToken, signal);
      const rate = await currencyRate(client, config);
      const local = Math.round((dailyBudgetUsd / rate) * 100) / 100;
      await client.post('/campaign/update/', { advertiser_id: config.advertiserId, campaign_id: campaignId, budget: local });
      const info = await client.get<{ list?: { currency?: string }[] }>('/advertiser/info/', {
        advertiser_ids: [config.advertiserId],
        fields: ['currency'],
      });
      return { dailyBudgetUsd: cents(local * rate), localAmount: local, currency: info.list?.[0]?.currency ?? 'USD' };
    },
  },

  async testConnection({ credentials, config, fetch: f, signal }) {
    await currencyRate(new TikTokClient(f, credentials.accessToken, signal), config);
  },

  async sync({ credentials, config, range, fetch: f, signal, logger }) {
    const client = new TikTokClient(f, credentials.accessToken, signal);
    const rate = await currencyRate(client, config);

    const rows: ReportRow[] = [];
    // Daily reports are requested in 30-day windows.
    for (const w of chunkRange(range, 30)) {
      for (let page = 1; ; page++) {
        const data = await client.get<{ list?: ReportRow[]; page_info?: { total_page?: number } }>('/report/integrated/get/', {
          advertiser_id: config.advertiserId,
          report_type: 'BASIC',
          data_level: 'AUCTION_CAMPAIGN',
          dimensions: ['campaign_id', 'stat_time_day'],
          metrics: ['spend', 'impressions', 'clicks', config.installMetric],
          start_date: w.from,
          end_date: w.to,
          page,
          page_size: 1000,
        });
        rows.push(...(data.list ?? []));
        if (page >= (data.page_info?.total_page ?? 1)) break;
      }
    }

    const campaigns: CampaignRecord[] = [];
    for (let page = 1; ; page++) {
      const data = await client.get<{ list?: CampaignRow[]; page_info?: { total_page?: number } }>('/campaign/get/', {
        advertiser_id: config.advertiserId,
        page,
        page_size: 1000,
      });
      campaigns.push(...(data.list ?? []).map((c) => mapCampaign(c, rate)));
      if (page >= (data.page_info?.total_page ?? 1)) break;
    }

    logger.info('tiktok-ads sync', { advertiser: config.advertiserId, rows: rows.length, campaigns: campaigns.length });
    return { metrics: mapReport(rows, rate, config.installMetric), campaigns };
  },
});

export default tiktokAds;
