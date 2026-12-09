import { ConnectorError, chunkRange, defineConnector, readError, toNumber, type MetricPoint } from '@orbitry/connector-sdk';
import { z } from 'zod';

const credentialsSchema = z.object({
  apiToken: z.string().min(10).describe('Adjust API token (Account settings > My profile > API token)'),
});

const configSchema = z.object({
  appToken: z.string().regex(/^[a-z0-9]{8,16}$/i).describe('Adjust app token (12 characters, under All apps)'),
});

const slug = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9_.-]+/g, '_').replace(/^_+|_+$/g, '') || 'unknown';

interface Row {
  day?: string;
  country_code?: string;
  os_name?: string;
  network?: string;
  campaign?: string;
  installs?: string | number;
}

/**
 * Report Service rows -> `attributed_installs` with source `adjust:<network>` and the campaign name
 * as campaignId, like AppsFlyer, so MMP numbers never add up with store or ad-network installs.
 */
export function mapAdjustRows(rows: Row[]): MetricPoint[] {
  const agg = new Map<string, MetricPoint>();
  for (const r of rows) {
    if (!r.day || !/^\d{4}-\d{2}-\d{2}$/.test(r.day)) continue;
    const os = (r.os_name ?? '').toLowerCase();
    const platform = os === 'ios' || os === 'ipados' ? 'ios' : os === 'android' ? 'android' : 'all';
    const country = /^[a-z]{2}$/i.test(r.country_code ?? '') ? r.country_code!.toUpperCase() : 'ZZ';
    const source = `adjust:${slug(r.network || 'organic')}`;
    const campaignId = r.campaign && r.campaign !== 'unknown' ? r.campaign : '';
    const key = [r.day, platform, country, source, campaignId].join('|');
    const prev = agg.get(key);
    agg.set(key, {
      date: r.day,
      metric: 'attributed_installs',
      value: (prev?.value ?? 0) + toNumber(r.installs),
      mode: 'set',
      platform: platform as MetricPoint['platform'],
      country,
      source,
      campaignId,
    });
  }
  return [...agg.values()];
}

async function report(f: typeof fetch, token: string, appToken: string, from: string, to: string, signal?: AbortSignal) {
  const url = new URL('https://automate.adjust.com/reports-service/report');
  url.searchParams.set('app_token__in', appToken);
  url.searchParams.set('date_period', `${from}:${to}`);
  url.searchParams.set('dimensions', 'day,country_code,os_name,network,campaign');
  url.searchParams.set('metrics', 'installs');
  const res = await f(url, { headers: { Authorization: `Bearer ${token}` }, signal });
  if (res.status === 401 || res.status === 403) throw new ConnectorError(`Adjust rejected the API token (${res.status})`, res.status);
  if (!res.ok) throw await readError(res, 'Adjust');
  return ((await res.json()) as { rows?: Row[] }).rows ?? [];
}

export const adjust = defineConnector({
  id: 'adjust',
  category: 'attribution',
  name: 'Adjust',
  description: 'Attributed installs per network, campaign, country and OS from the Adjust Report Service API.',
  docsUrl: 'https://dev.adjust.com/en/api/rs-api/',
  capabilities: ['read:metrics'],
  scope: 'app',
  lookbackDays: 7,
  backfillDays: 30,
  minSyncIntervalMinutes: 180,
  credentialsSchema,
  configSchema,

  async testConnection({ credentials, config, fetch: f, signal }) {
    const day = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    await report(f, credentials.apiToken, config.appToken, day, day, signal);
  },

  async sync({ credentials, config, range, fetch: f, signal }) {
    const metrics: MetricPoint[] = [];
    for (const w of chunkRange(range, 31)) metrics.push(...mapAdjustRows(await report(f, credentials.apiToken, config.appToken, w.from, w.to, signal)));
    return { metrics };
  },
});

export default adjust;
