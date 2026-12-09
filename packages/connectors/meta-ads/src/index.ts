import {
  ConnectorError,
  defineConnector,
  type CampaignRecord,
  type MetricPoint,
} from '@orbitry/connector-sdk';
import { z } from 'zod';
import { DEFAULT_API_VERSION, GraphClient } from './graph';

const credentialsSchema = z.object({
  accessToken: z
    .string()
    .min(20)
    .describe('Long-lived access token with ads_read (a System User token from Business Settings works best)'),
  appSecret: z
    .string()
    .min(8)
    .optional()
    .describe('App secret of your Meta app; enables appsecret_proof on every call'),
});

const configSchema = z.object({
  adAccountId: z
    .string()
    .regex(/^(act_)?\d+$/, 'Ad account id looks like act_1234567890')
    .transform((v) => (v.startsWith('act_') ? v : `act_${v}`))
    .describe('Ad account id, e.g. act_1234567890'),
  apiVersion: z
    .string()
    .regex(/^v\d+\.\d+$/)
    .default(DEFAULT_API_VERSION)
    .describe('Graph API version'),
  /** Required when the ad account does not bill in USD. 1 unit of account currency = fxRateToUsd USD. */
  fxRateToUsd: z.number().positive().optional().describe('Conversion rate from the ad account currency to USD'),
  breakdownByCountry: z.boolean().default(true).describe('Store spend and installs per country'),
  installActionTypes: z
    .array(z.string())
    .default(['mobile_app_install'])
    .describe('Insights action types counted as installs'),
});

type Config = z.infer<typeof configSchema>;

interface AccountInfo {
  id: string;
  name?: string;
  currency?: string;
  timezone_name?: string;
  account_status?: number;
}

interface InsightRow {
  campaign_id?: string;
  date_start: string;
  country?: string;
  spend?: string;
  impressions?: string;
  clicks?: string;
  actions?: { action_type: string; value: string }[];
}

interface CampaignRow {
  id: string;
  name: string;
  effective_status?: string;
  status?: string;
  objective?: string;
  daily_budget?: string;
  lifetime_budget?: string;
  updated_time?: string;
}

/** Account currency -> USD multiplier. Budgets come in the currency's minor unit (cents). */
export function usdRate(account: AccountInfo, config: Config): number {
  const currency = (account.currency ?? 'USD').toUpperCase();
  if (currency === 'USD') return 1;
  if (config.fxRateToUsd) return config.fxRateToUsd;
  throw new ConnectorError(
    `Ad account ${account.id} bills in ${currency}. Set fxRateToUsd in the connection config so spend can be shown in USD.`,
    400,
  );
}

const num = (v: string | undefined) => {
  const n = v === undefined ? 0 : Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Pure mapping from insights rows to metric points. Exported for tests. */
export function mapInsights(rows: InsightRow[], rate: number, installTypes: string[]): MetricPoint[] {
  const types = new Set(installTypes);
  const out: MetricPoint[] = [];
  for (const r of rows) {
    const dims = {
      date: r.date_start,
      mode: 'set' as const,
      source: 'meta-ads',
      campaignId: r.campaign_id ?? '',
      country: r.country && /^[A-Za-z]{2}$/.test(r.country) ? r.country.toUpperCase() : 'ZZ',
    };
    const installs = (r.actions ?? []).filter((a) => types.has(a.action_type)).reduce((s, a) => s + num(a.value), 0);
    out.push({ ...dims, metric: 'spend', value: Math.round(num(r.spend) * rate * 100) / 100 });
    out.push({ ...dims, metric: 'impressions', value: num(r.impressions) });
    out.push({ ...dims, metric: 'clicks', value: num(r.clicks) });
    out.push({ ...dims, metric: 'ad_installs', value: installs });
  }
  return out;
}

export function mapCampaign(c: CampaignRow, rate: number): CampaignRecord {
  const raw = c.effective_status ?? c.status ?? '';
  const status: CampaignRecord['status'] =
    raw === 'ACTIVE'
      ? 'active'
      : raw.includes('PAUSED')
        ? 'paused'
        : raw === 'ARCHIVED'
          ? 'archived'
          : raw === 'DELETED'
            ? 'deleted'
            : 'other';
  // Budgets are integers in the currency's minor unit.
  const budget = (v?: string) => (v && Number(v) > 0 ? Math.round((Number(v) / 100) * rate * 100) / 100 : null);
  return {
    externalId: c.id,
    name: c.name,
    status,
    rawStatus: raw || undefined,
    objective: c.objective,
    dailyBudget: budget(c.daily_budget),
    lifetimeBudget: budget(c.lifetime_budget),
    updatedAt: c.updated_time ? new Date(c.updated_time) : null,
  };
}

export const metaAds = defineConnector({
  id: 'meta-ads',
  name: 'Meta Ads',
  description:
    'Daily spend, impressions, clicks and app installs per campaign from Facebook and Instagram ads, plus campaign names, status and budgets.',
  docsUrl: 'https://developers.facebook.com/docs/marketing-api/insights',
  capabilities: ['read:metrics', 'read:campaigns'],
  scope: 'app',
  // Meta keeps updating recent days as conversions are attributed (default 7-day click window).
  lookbackDays: 7,
  backfillDays: 30,
  credentialsSchema,
  configSchema,

  campaignActions: {
    async setStatus({ credentials, config, fetch: f, signal }, { campaignId, status }) {
      const graph = new GraphClient(f, credentials, config.apiVersion, signal);
      await graph.post(campaignId, { status: status === 'active' ? 'ACTIVE' : 'PAUSED' });
    },
    async setDailyBudget({ credentials, config, fetch: f, signal }, { campaignId, dailyBudgetUsd }) {
      const graph = new GraphClient(f, credentials, config.apiVersion, signal);
      const account = await graph.get<AccountInfo>(config.adAccountId, { fields: 'id,currency' });
      const rate = usdRate(account, config);
      const local = dailyBudgetUsd / rate;
      // Budgets are integers in the currency's minor unit. Only works for campaign-level (CBO) budgets.
      const minor = Math.round(local * 100);
      try {
        await graph.post(campaignId, { daily_budget: String(minor) });
      } catch (err) {
        const msg = (err as Error).message;
        if (/budget/i.test(msg)) {
          throw new ConnectorError(`${msg}. Orbitry changes campaign-level budgets only (Advantage campaign budget); this campaign may budget at the ad set level.`, 400);
        }
        throw err;
      }
      return { dailyBudgetUsd: Math.round(minor / 100 * rate * 100) / 100, localAmount: minor / 100, currency: account.currency ?? 'USD' };
    },
  },

  async testConnection({ credentials, config, fetch: f, signal }) {
    const graph = new GraphClient(f, credentials, config.apiVersion, signal);
    const account = await graph.get<AccountInfo>(config.adAccountId, { fields: 'id,name,currency,account_status' });
    usdRate(account, config);
  },

  async sync({ credentials, config, range, fetch: f, signal, logger }) {
    const graph = new GraphClient(f, credentials, config.apiVersion, signal);
    const account = await graph.get<AccountInfo>(config.adAccountId, {
      fields: 'id,name,currency,timezone_name',
    });
    const rate = usdRate(account, config);

    const rows: InsightRow[] = [];
    for await (const row of graph.paginate<InsightRow>(`${config.adAccountId}/insights`, {
      level: 'campaign',
      time_increment: '1',
      time_range: JSON.stringify({ since: range.from, until: range.to }),
      fields: 'campaign_id,spend,impressions,clicks,actions',
      ...(config.breakdownByCountry ? { breakdowns: 'country' } : {}),
      limit: '500',
    })) {
      rows.push(row);
    }

    const campaigns: CampaignRecord[] = [];
    for await (const c of graph.paginate<CampaignRow>(`${config.adAccountId}/campaigns`, {
      fields: 'id,name,status,effective_status,objective,daily_budget,lifetime_budget,updated_time',
      limit: '200',
    })) {
      campaigns.push(mapCampaign(c, rate));
    }

    logger.info('meta-ads sync', {
      account: account.id,
      currency: account.currency,
      timezone: account.timezone_name,
      rows: rows.length,
      campaigns: campaigns.length,
    });
    return { metrics: mapInsights(rows, rate, config.installActionTypes), campaigns };
  },
});

export default metaAds;
