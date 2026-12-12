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
  keyId: z.string().min(8).describe('Service account Key ID (Unity Cloud > Administration > Service accounts, role "Advertise Stats API Viewer")'),
  secretKey: z.string().min(8).describe('Service account Secret key, shown once when the key is created'),
});

const configSchema = z.object({
  organizationId: z
    .string()
    .regex(/^\d+$/, 'Digits only: use "Organization core ID", not the other organization id')
    .describe('Organization core ID: Unity Ads User Acquisition dashboard > Settings'),
  appIds: z
    .string()
    .optional()
    .describe('Only count campaigns for these advertised apps (store ids, comma separated). Leave empty for every app'),
});

interface Row {
  timestamp?: string;
  campaignId?: string;
  campaignName?: string;
  country?: string;
  platform?: string;
  starts?: number | string;
  clicks?: number | string;
  installs?: number | string;
  spend?: number | string;
}

const platformOf = (p?: string): Platform => {
  const v = (p ?? '').toLowerCase();
  return v === 'ios' ? 'ios' : v === 'android' ? 'android' : 'other';
};

/** One row per day, campaign, country and platform. "starts" are Unity's impressions. Exported for tests. */
export function mapAcquisitions(rows: Row[]): { metrics: MetricPoint[]; campaigns: CampaignRecord[] } {
  const metrics: MetricPoint[] = [];
  const campaigns = new Map<string, CampaignRecord>();
  for (const r of rows) {
    const date = (r.timestamp ?? '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const campaignId = r.campaignId ?? '';
    if (campaignId && !campaigns.has(campaignId)) campaigns.set(campaignId, { externalId: campaignId, name: r.campaignName || campaignId, status: 'other' });
    const base = { date, mode: 'set' as const, platform: platformOf(r.platform), country: (r.country || 'ZZ').toUpperCase(), campaignId, source: 'unity-ads' };
    metrics.push(
      { ...base, metric: 'spend', value: toNumber(r.spend) },
      { ...base, metric: 'impressions', value: toNumber(r.starts) },
      { ...base, metric: 'clicks', value: toNumber(r.clicks) },
      { ...base, metric: 'ad_installs', value: toNumber(r.installs) },
    );
  }
  return { metrics, campaigns: [...campaigns.values()] };
}

async function acquisitions(f: typeof fetch, c: z.infer<typeof credentialsSchema>, config: z.infer<typeof configSchema>, from: string, to: string, signal?: AbortSignal): Promise<Row[]> {
  const url = new URL(`https://services.api.unity.com/advertise/stats/v2/organizations/${config.organizationId}/reports/acquisitions`);
  url.searchParams.set('start', `${from}T00:00:00Z`);
  url.searchParams.set('end', `${addDays(to, 1)}T00:00:00Z`); // end is exclusive
  url.searchParams.set('scale', 'day');
  url.searchParams.set('metrics', 'starts,clicks,installs,spend');
  url.searchParams.set('breakdowns', 'campaign,country,platform');
  url.searchParams.set('format', 'json');
  if (config.appIds) url.searchParams.set('appIds', config.appIds.replace(/\s+/g, ''));
  const auth = Buffer.from(`${c.keyId}:${c.secretKey}`).toString('base64');
  const res = await f(url, { headers: { authorization: `Basic ${auth}`, accept: 'application/json' }, signal });
  if (res.status === 204) return [];
  if (res.status === 401) throw new ConnectorError('Unity rejected the service account key (401).', 401);
  if (res.status === 403) throw new ConnectorError('The service account lacks the "Advertise Stats API Viewer" role for this organization (403).', 403);
  if (res.status === 429) throw new ConnectorError('Unity allows 30 statistics requests per 30 minutes; the next sync will retry.', 429);
  if (!res.ok) throw await readError(res, 'Unity Ads');
  const body = (await res.json()) as { data?: Row[] } | Row[];
  return Array.isArray(body) ? body : (body.data ?? []);
}

export const unityAds = defineConnector({
  id: 'unity-ads',
  category: 'ads',
  name: 'Unity Ads',
  description: 'User acquisition spend, starts, clicks and installs per campaign, country and platform from the Unity Advertising Statistics API.',
  docsUrl: 'https://docs.unity.com/en-us/grow/acquire',
  capabilities: ['read:metrics', 'read:campaigns'],
  scope: 'app',
  lookbackDays: 3,
  backfillDays: 30,
  // 30 requests per 30 minutes per organization.
  minSyncIntervalMinutes: 60,
  credentialsSchema,
  configSchema,

  async testConnection({ credentials, config, fetch: f, signal }) {
    const day = addDays(new Date().toISOString().slice(0, 10), -1);
    await acquisitions(f, credentials, config, day, day, signal);
  },

  async sync({ credentials, config, range, fetch: f, signal, logger }) {
    const rows: Row[] = [];
    for (const w of chunkRange(range, 31)) rows.push(...(await acquisitions(f, credentials, config, w.from, w.to, signal)));
    const out = mapAcquisitions(rows);
    logger.info('unity-ads sync', { rows: rows.length, campaigns: out.campaigns.length });
    return out;
  },
});

export default unityAds;
