import {
  ConnectorError,
  addDays,
  chunkRange,
  defineConnector,
  readError,
  toNumber,
  type ActionContext,
  type CampaignRecord,
  type MetricPoint,
} from '@orbitry/connector-sdk';
import { z } from 'zod';

const credentialsSchema = z.object({
  clientId: z.string().min(5).describe('OAuth app Client ID (Snapchat Business Manager > Business Details > OAuth apps)'),
  clientSecret: z.string().min(5).describe('OAuth app Client Secret'),
  refreshToken: z.string().min(10).describe('Refresh token from the OAuth consent of a member of the ad account (scope snapchat-marketing-api)'),
});

const configSchema = z.object({
  adAccountId: z.string().uuid('Ad account ids are UUIDs').describe('Ad account id: Ads Manager > the account menu > Ad account details'),
  fxRateToUsd: z.number().positive().optional().describe('Conversion rate from the ad account currency to USD, when it is not USD'),
});

type Credentials = z.infer<typeof credentialsSchema>;
const API = 'https://adsapi.snapchat.com/v1';

async function accessToken(f: typeof fetch, c: Credentials, signal?: AbortSignal, save?: ActionContext<Credentials, unknown>['saveCredentials']) {
  const res = await f('https://accounts.snapchat.com/login/oauth2/access_token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: c.refreshToken, client_id: c.clientId, client_secret: c.clientSecret }),
    signal,
  });
  if (!res.ok) throw await readError(res, 'Snapchat OAuth');
  const body = (await res.json()) as { access_token?: string; refresh_token?: string };
  if (!body.access_token) throw new ConnectorError('Snapchat OAuth returned no access token');
  if (body.refresh_token && body.refresh_token !== c.refreshToken) await save?.({ refreshToken: body.refresh_token });
  return body.access_token;
}

async function get<T>(f: typeof fetch, token: string, path: string, signal?: AbortSignal): Promise<T> {
  const res = await f(`${API}${path}`, { headers: { authorization: `Bearer ${token}` }, signal });
  if (res.status === 401) throw new ConnectorError('Snapchat rejected the access token (401). Reconnect with a fresh refresh token.', 401);
  if (!res.ok) throw await readError(res, 'Snapchat Ads');
  return (await res.json()) as T;
}

/** "+03:00" style UTC offset of a time zone on a given day. Exported for tests. */
export function offsetOn(date: string, timeZone: string): string {
  const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(new Date(`${date}T12:00:00Z`))
    .find((p) => p.type === 'timeZoneName')?.value;
  const m = /GMT([+-]\d{2}:\d{2})?/.exec(name ?? '');
  return m?.[1] ?? '+00:00';
}

interface Day {
  start_time?: string;
  stats?: { impressions?: number; swipes?: number; spend?: number; total_installs?: number };
}
interface StatsResponse {
  timeseries_stats?: {
    timeseries_stat?: {
      id?: string;
      timeseries?: Day[];
      breakdown_stats?: { campaign?: { id?: string; timeseries?: Day[] }[] };
    };
  }[];
}

/** Per-campaign daily stats; spend is in micro-currency of the ad account. Exported for tests. */
export function mapStats(body: StatsResponse, usd: number): MetricPoint[] {
  const out: MetricPoint[] = [];
  for (const t of body.timeseries_stats ?? []) {
    const stat = t.timeseries_stat;
    const series = stat?.breakdown_stats?.campaign?.length ? stat.breakdown_stats.campaign : [{ id: '', timeseries: stat?.timeseries ?? [] }];
    for (const c of series) {
      for (const d of c.timeseries ?? []) {
        const date = (d.start_time ?? '').slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
        const base = { date, mode: 'set' as const, campaignId: c.id ?? '', source: 'snapchat-ads' };
        out.push(
          { ...base, metric: 'spend', value: Math.round((toNumber(d.stats?.spend) / 1_000_000) * usd * 100) / 100 },
          { ...base, metric: 'impressions', value: toNumber(d.stats?.impressions) },
          { ...base, metric: 'clicks', value: toNumber(d.stats?.swipes) },
          { ...base, metric: 'ad_installs', value: toNumber(d.stats?.total_installs) },
        );
      }
    }
  }
  return out;
}

const STATUS: Record<string, CampaignRecord['status']> = { ACTIVE: 'active', PAUSED: 'paused' };

export const snapchatAds = defineConnector({
  id: 'snapchat-ads',
  category: 'ads',
  name: 'Snapchat Ads',
  description: 'Spend, impressions, swipes and app installs per campaign and day from the Snapchat Marketing API.',
  docsUrl: 'https://developers.snap.com/marketing-api/Ads-API/measurement',
  capabilities: ['read:metrics', 'read:campaigns'],
  scope: 'app',
  // Snapchat finalizes metrics 48 hours after the end of the day.
  lookbackDays: 3,
  backfillDays: 30,
  credentialsSchema,
  configSchema,

  async testConnection({ credentials, config, fetch: f, signal }) {
    const token = await accessToken(f, credentials, signal);
    await get(f, token, `/adaccounts/${config.adAccountId}`, signal);
  },

  async sync({ credentials, config, range, fetch: f, signal, logger }) {
    const token = await accessToken(f, credentials, signal);
    const acct = await get<{ adaccounts?: { adaccount?: { timezone?: string; currency?: string } }[] }>(f, token, `/adaccounts/${config.adAccountId}`, signal);
    const { timezone = 'UTC', currency = 'USD' } = acct.adaccounts?.[0]?.adaccount ?? {};
    let usd = 1;
    if (currency.toUpperCase() !== 'USD') {
      if (!config.fxRateToUsd) throw new ConnectorError(`This ad account bills in ${currency}. Set fxRateToUsd in the connection config.`);
      usd = config.fxRateToUsd;
    }

    const list = await get<{ campaigns?: { campaign?: { id: string; name: string; status?: string; daily_budget_micro?: number } }[] }>(
      f,
      token,
      `/adaccounts/${config.adAccountId}/campaigns`,
      signal,
    );
    const campaigns: CampaignRecord[] = (list.campaigns ?? [])
      .map((c) => c.campaign)
      .filter((c): c is NonNullable<typeof c> => !!c)
      .map((c) => ({
        externalId: c.id,
        name: c.name,
        status: STATUS[c.status ?? ''] ?? 'other',
        rawStatus: c.status,
        dailyBudget: c.daily_budget_micro ? Math.round((c.daily_budget_micro / 1_000_000) * usd * 100) / 100 : null,
      }));

    const metrics: MetricPoint[] = [];
    // Daily stats must start and end on day boundaries in the ad account's time zone; 31 days per call.
    for (const w of chunkRange(range, 31)) {
      const end = addDays(w.to, 1);
      const q = new URLSearchParams({
        granularity: 'DAY',
        breakdown: 'campaign',
        fields: 'impressions,swipes,spend,total_installs',
        start_time: `${w.from}T00:00:00.000${offsetOn(w.from, timezone)}`,
        end_time: `${end}T00:00:00.000${offsetOn(end, timezone)}`,
      });
      metrics.push(...mapStats(await get<StatsResponse>(f, token, `/adaccounts/${config.adAccountId}/stats?${q}`, signal), usd));
    }
    logger.info('snapchat-ads sync', { campaigns: campaigns.length, points: metrics.length });
    return { metrics, campaigns };
  },
});

export default snapchatAds;
