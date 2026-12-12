import {
  ConnectorError,
  addDays,
  chunkRange,
  defineConnector,
  readError,
  toNumber,
  type CampaignRecord,
  type MetricPoint,
  type Platform,
} from '@orbitry/connector-sdk';
import { z } from 'zod';

const credentialsSchema = z.object({
  reportKey: z.string().min(20).describe('Report Key from the AppLovin (Axon) Ads dashboard: Account > API keys'),
});

const configSchema = z.object({
  packageName: z
    .string()
    .optional()
    .describe('Only count campaigns that promote this app (its package name or bundle id). Leave empty for the whole account'),
});

const WINDOW_DAYS = 45;
const COLUMNS = 'day,campaign,campaign_id_external,platform,country,impressions,clicks,conversions,cost';

interface Row {
  day?: string;
  campaign?: string;
  campaign_id_external?: string;
  platform?: string;
  country?: string;
  impressions?: string | number;
  clicks?: string | number;
  conversions?: string | number;
  cost?: string | number;
}

const platformOf = (p?: string): Platform => (p === 'ios' || p === 'tvos' ? 'ios' : p === 'android' || p === 'fireos' ? 'android' : 'other');

/** Daily spend, impressions, clicks and installs per campaign and country. Exported for tests. */
export function mapAdvertiserRows(rows: Row[]): { metrics: MetricPoint[]; campaigns: CampaignRecord[] } {
  const agg = new Map<string, MetricPoint>();
  const campaigns = new Map<string, CampaignRecord>();
  for (const r of rows) {
    if (!r.day || !/^\d{4}-\d{2}-\d{2}$/.test(r.day)) continue;
    const campaignId = r.campaign_id_external || r.campaign || '';
    if (campaignId && !campaigns.has(campaignId)) campaigns.set(campaignId, { externalId: campaignId, name: r.campaign || campaignId, status: 'other' });
    const platform = platformOf(r.platform);
    const country = (r.country || 'ZZ').toUpperCase();
    const values = { spend: toNumber(r.cost), impressions: toNumber(r.impressions), clicks: toNumber(r.clicks), ad_installs: toNumber(r.conversions) };
    for (const [metric, value] of Object.entries(values) as [MetricPoint['metric'], number][]) {
      const key = `${r.day}|${metric}|${campaignId}|${platform}|${country}`;
      const prev = agg.get(key);
      if (prev) prev.value += value;
      else agg.set(key, { date: r.day, metric, value, mode: 'set', platform, country, campaignId, source: 'applovin-ads' });
    }
  }
  return { metrics: [...agg.values()], campaigns: [...campaigns.values()] };
}

async function report(f: typeof fetch, key: string, from: string, to: string, packageName: string | undefined, signal?: AbortSignal): Promise<Row[]> {
  const url = new URL('https://r.applovin.com/report');
  url.searchParams.set('api_key', key);
  url.searchParams.set('report_type', 'advertiser');
  url.searchParams.set('start', from);
  url.searchParams.set('end', to);
  url.searchParams.set('columns', COLUMNS);
  url.searchParams.set('format', 'json');
  url.searchParams.set('not_zero', '1');
  if (packageName) url.searchParams.set('filter_campaign_package_name', packageName);
  const res = await f(url, { signal });
  if (res.status === 401 || res.status === 403) throw new ConnectorError('AppLovin rejected the Report Key (401).', 401);
  if (!res.ok) throw await readError(res, 'AppLovin Ads');
  const body = (await res.json()) as { code?: number; results?: Row[]; message?: string } | Row[];
  if (Array.isArray(body)) return body;
  if (body.code !== undefined && body.code !== 200) throw new ConnectorError(`AppLovin Ads answered ${body.code}${body.message ? `: ${body.message}` : ''}`);
  return body.results ?? [];
}

export const applovinAds = defineConnector({
  id: 'applovin-ads',
  category: 'ads',
  name: 'AppLovin Ads',
  description: 'User acquisition spend, impressions, clicks and installs per campaign and country from the AppLovin (Axon) Reporting API.',
  docsUrl: 'https://support.applovin.com/en/growth/promoting-your-apps/api/reporting-api',
  capabilities: ['read:metrics', 'read:campaigns'],
  scope: 'app',
  lookbackDays: 3,
  backfillDays: 30,
  minSyncIntervalMinutes: 60,
  credentialsSchema,
  configSchema,

  async testConnection({ credentials, config, fetch: f, signal }) {
    const day = addDays(new Date().toISOString().slice(0, 10), -1);
    await report(f, credentials.reportKey, day, day, config.packageName, signal);
  },

  async sync({ credentials, config, range, fetch: f, signal, logger }) {
    const oldest = addDays(new Date().toISOString().slice(0, 10), -(WINDOW_DAYS - 1));
    const from = range.from < oldest ? oldest : range.from;
    if (from > range.to) return { metrics: [] };
    const rows: Row[] = [];
    for (const w of chunkRange({ from, to: range.to }, 31)) rows.push(...(await report(f, credentials.reportKey, w.from, w.to, config.packageName, signal)));
    const out = mapAdvertiserRows(rows);
    logger.info('applovin-ads sync', { rows: rows.length, campaigns: out.campaigns.length });
    return out;
  },
});

export default applovinAds;
