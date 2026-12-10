import {
  ConnectorError,
  defineConnector,
  type AdRecord,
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

interface AdRow {
  id: string;
  name: string;
  campaign_id?: string;
  adset_id?: string;
  effective_status?: string;
  creative?: { thumbnail_url?: string; image_url?: string; body?: string; title?: string };
}
interface AdInsightRow {
  ad_id?: string;
  spend?: string;
  impressions?: string;
  clicks?: string;
  actions?: { action_type: string; value: string }[];
}

/** Ads plus their insights over the range, merged. Exported for tests. */
export function mapAds(ads: AdRow[], insights: AdInsightRow[], rate: number, installTypes: string[]): AdRecord[] {
  const types = new Set(installTypes);
  const byAd = new Map(insights.map((r) => [r.ad_id, r]));
  return ads.map((a) => {
    const r = byAd.get(a.id);
    const st = a.effective_status ?? '';
    return {
      externalId: a.id,
      name: a.name,
      campaignId: a.campaign_id ?? '',
      adsetId: a.adset_id ?? null,
      status: st === 'ACTIVE' ? 'active' : st === 'ARCHIVED' || st === 'DELETED' ? 'archived' : st.includes('PAUSED') ? 'paused' : 'other',
      thumbnailUrl: a.creative?.thumbnail_url ?? a.creative?.image_url ?? null,
      body: a.creative?.body ?? null,
      title: a.creative?.title ?? null,
      spend: Math.round(num(r?.spend) * rate * 100) / 100,
      impressions: num(r?.impressions),
      clicks: num(r?.clicks),
      installs: (r?.actions ?? []).filter((x) => types.has(x.action_type)).reduce((t, x) => t + num(x.value), 0),
    };
  });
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

export const createOptionsSchema = z.object({
  pageId: z.string().regex(/^\d+$/).describe('Facebook Page the ad runs as'),
  applicationId: z.string().regex(/^\d+$/).describe('Meta app id of your mobile app (registered in Meta for Developers)'),
  instagramActorId: z.string().regex(/^\d+$/).optional().describe('Instagram account id to run the ad as, if different'),
  ageMin: z.number().int().min(13).max(65).default(18),
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Wait until an uploaded ad video is processed, then return a thumbnail URL (creatives need one). */
async function videoReady(graph: GraphClient, videoId: string, wait = sleep) {
  for (let i = 0; i < 60; i++) {
    const v = await graph.get<{ status?: { video_status?: string }; picture?: string }>(videoId, { fields: 'status,picture' });
    if (v.status?.video_status === 'ready' && v.picture) return v.picture;
    if (v.status?.video_status === 'error') throw new ConnectorError('Meta could not process the video', 400);
    await wait(5000);
  }
  throw new ConnectorError('Meta is still processing the video after 5 minutes; try again later', 504);
}

/** Exported for tests: lets them skip the real wait. */
export const internals = { wait: sleep };

export const metaAds = defineConnector({
  id: 'meta-ads',
  category: 'ads',
  name: 'Meta Ads',
  description:
    'Daily spend, impressions, clicks and app installs per campaign from Facebook and Instagram ads, plus campaign names, status and budgets.',
  docsUrl: 'https://developers.facebook.com/docs/marketing-api/insights',
  capabilities: ['read:metrics', 'read:campaigns', 'write:campaigns'],
  scope: 'app',
  // Meta keeps updating recent days as conversions are attributed (default 7-day click window).
  lookbackDays: 7,
  backfillDays: 30,
  credentialsSchema,
  configSchema,

  campaignActions: {
    createOptionsSchema,
    /**
     * App promotion campaign (Advantage campaign budget, so Orbitry can change the budget later)
     * -> ad set (installs, countries, OS) -> media -> creative -> ad. Everything starts PAUSED.
     */
    async createCampaign({ credentials, config, fetch: f, signal }, spec) {
      const o = createOptionsSchema.parse(spec.options);
      const graph = new GraphClient(f, credentials, config.apiVersion, signal);
      const account = await graph.get<AccountInfo>(config.adAccountId, { fields: 'id,currency' });
      const rate = usdRate(account, config);
      const minor = Math.round((spec.dailyBudgetUsd / rate) * 100);
      const created: Record<string, string> = {};

      const campaign = await graph.post<{ id: string }>(`${config.adAccountId}/campaigns`, {
        name: spec.name,
        objective: 'OUTCOME_APP_PROMOTION',
        status: 'PAUSED',
        special_ad_categories: '[]',
        daily_budget: String(minor),
        bid_strategy: 'LOWEST_COST_WITHOUT_CAP',
      });
      created.campaign = campaign.id;

      const adset = await graph.post<{ id: string }>(`${config.adAccountId}/adsets`, {
        name: `${spec.name} · ${spec.countries.join(',')}`,
        campaign_id: campaign.id,
        optimization_goal: 'APP_INSTALLS',
        billing_event: 'IMPRESSIONS',
        promoted_object: JSON.stringify({ application_id: o.applicationId, object_store_url: spec.storeUrl }),
        targeting: JSON.stringify({
          geo_locations: { countries: spec.countries },
          user_os: [spec.platform === 'ios' ? 'iOS' : 'Android'],
          age_min: o.ageMin,
        }),
        status: 'PAUSED',
      });
      created.adset = adset.id;

      const asset = spec.creative.asset;
      const cta = { type: 'INSTALL_MOBILE_APP', value: { link: spec.storeUrl } };
      let story: Record<string, unknown>;
      if (asset.kind === 'video') {
        const video = await graph.post<{ id: string }>(`${config.adAccountId}/advideos`, { file_url: asset.url, name: asset.name });
        created.video = video.id;
        const thumb = await videoReady(graph, video.id, internals.wait);
        story = {
          video_data: { video_id: video.id, image_url: thumb, message: spec.creative.primaryText, title: spec.creative.headline ?? undefined, call_to_action: cta },
        };
      } else {
        const bytes = await asset.read();
        const img = await graph.post<{ images: Record<string, { hash: string }> }>(`${config.adAccountId}/adimages`, {
          bytes: Buffer.from(bytes).toString('base64'),
          name: asset.name,
        });
        const hash = Object.values(img.images)[0]?.hash;
        if (!hash) throw new ConnectorError('Meta did not return an image hash', 502);
        created.image = hash;
        story = {
          link_data: { image_hash: hash, link: spec.storeUrl, message: spec.creative.primaryText, name: spec.creative.headline ?? undefined, call_to_action: cta },
        };
      }

      const creative = await graph.post<{ id: string }>(`${config.adAccountId}/adcreatives`, {
        name: `${spec.name} creative`,
        object_story_spec: JSON.stringify({ page_id: o.pageId, instagram_actor_id: o.instagramActorId, ...story }),
      });
      created.creative = creative.id;

      const ad = await graph.post<{ id: string }>(`${config.adAccountId}/ads`, {
        name: `${spec.name} ad`,
        adset_id: adset.id,
        creative: JSON.stringify({ creative_id: creative.id }),
        status: 'PAUSED',
      });
      created.ad = ad.id;

      return {
        campaign: {
          externalId: campaign.id,
          name: spec.name,
          status: 'paused',
          rawStatus: 'PAUSED',
          objective: 'OUTCOME_APP_PROMOTION',
          dailyBudget: Math.round((minor / 100) * rate * 100) / 100,
        },
        created,
      };
    },
    async listAds({ credentials, config, fetch: f, signal }, { campaignId, since, until }) {
      const graph = new GraphClient(f, credentials, config.apiVersion, signal);
      const account = await graph.get<AccountInfo>(config.adAccountId, { fields: 'id,currency' });
      const rate = usdRate(account, config);
      const parent = campaignId ?? config.adAccountId;
      const ads: AdRow[] = [];
      for await (const a of graph.paginate<AdRow>(`${parent}/ads`, {
        fields: 'id,name,campaign_id,adset_id,effective_status,creative{thumbnail_url,image_url,body,title}',
        limit: '200',
      }, 10)) ads.push(a);
      const insights: AdInsightRow[] = [];
      for await (const r of graph.paginate<AdInsightRow>(`${parent}/insights`, {
        level: 'ad',
        fields: 'ad_id,spend,impressions,clicks,actions',
        time_range: JSON.stringify({ since, until }),
        limit: '500',
      }, 20)) insights.push(r);
      return mapAds(ads, insights, rate, config.installActionTypes);
    },
    async setAdStatus({ credentials, config, fetch: f, signal }, { adId, status }) {
      const graph = new GraphClient(f, credentials, config.apiVersion, signal);
      await graph.post(adId, { status: status === 'active' ? 'ACTIVE' : 'PAUSED' });
    },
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
