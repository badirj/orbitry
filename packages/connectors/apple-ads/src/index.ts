import {
  ConnectorError,
  addDays,
  cents,
  chunkRange,
  defineConnector,
  readError,
  signJwt,
  toNumber,
  usdMultiplier,
  type CampaignRecord,
  type MetricPoint,
} from '@orbitry/connector-sdk';
import { z } from 'zod';

/**
 * Apple Ads Platform API v1 (api.ads.apple.com/v1), which replaces Campaign Management API v5
 * (sunset 26 Jan 2027). Apple's reference pages were not machine-readable when this was written;
 * paths and field names follow published migration notes, and the response parser accepts both
 * the v1 envelope (`result`) and the v5 shape (`data.reportingDataResponse.row`).
 * Verify against a live account before relying on it.
 */
const API = 'https://api.ads.apple.com/v1';
const TOKEN_URL = 'https://appleid.apple.com/auth/oauth2/token';

const credentialsSchema = z.object({
  clientId: z.string().min(5).describe('Client id from Apple Ads > Account Settings > API (SEARCHADS.…)'),
  teamId: z.string().min(5).describe('Team id shown with the API client'),
  keyId: z.string().min(5).describe('Key id of the uploaded public key'),
  privateKey: z.string().min(50).describe('EC P-256 private key (PEM) whose public key you uploaded to Apple Ads'),
});

const configSchema = z.object({
  adAccountId: z.string().regex(/^\d+$/, 'Numeric ad account id (formerly orgId)').describe('Ad account id (formerly orgId)'),
  fxRateToUsd: z.number().positive().optional().describe('Conversion rate from the ad account currency to USD'),
  installMetric: z
    .enum(['totalInstalls', 'tapInstalls'])
    .default('totalInstalls')
    .describe('totalInstalls = tap + view-through installs'),
});

type Credentials = z.infer<typeof credentialsSchema>;

export function clientSecret(c: Credentials, now = Math.floor(Date.now() / 1000)): string {
  return signJwt({
    alg: 'ES256',
    privateKey: c.privateKey,
    header: { kid: c.keyId },
    payload: { sub: c.clientId, iss: c.teamId, aud: 'https://appleid.apple.com', iat: now, exp: now + 3600 },
  });
}

async function accessToken(f: typeof fetch, c: Credentials, signal?: AbortSignal): Promise<string> {
  const res = await f(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: c.clientId,
      client_secret: clientSecret(c),
      scope: 'searchadsorg',
    }),
    signal,
  });
  if (!res.ok) throw await readError(res, 'Apple OAuth');
  const body = (await res.json()) as { access_token?: string };
  if (!body.access_token) throw new ConnectorError('Apple OAuth returned no access token');
  return body.access_token;
}

interface Money {
  amount?: string | number;
  currency?: string;
}
interface DayRow {
  date?: string;
  localSpend?: Money;
  impressions?: number;
  taps?: number;
  totalInstalls?: number;
  tapInstalls?: number;
  installs?: number;
}
interface ReportRow {
  metadata?: Record<string, any>;
  granularity?: DayRow[];
  days?: DayRow[];
}

/** Pull the rows out of either the v1 or the v5 response envelope. */
export function extractRows(body: any): ReportRow[] {
  return (
    body?.result?.rows ??
    body?.result?.row ??
    body?.result?.reportingDataResponse?.row ??
    body?.data?.reportingDataResponse?.row ??
    []
  );
}

function statusOf(raw?: string): CampaignRecord['status'] {
  const s = (raw ?? '').toUpperCase();
  if (s === 'RUNNING' || s === 'ENABLED' || s === 'ACTIVE') return 'active';
  if (s.includes('PAUSE') || s === 'ON_HOLD') return 'paused';
  if (s === 'DELETED') return 'deleted';
  return 'other';
}

export function mapReport(
  rows: ReportRow[],
  config: z.infer<typeof configSchema>,
): { metrics: MetricPoint[]; campaigns: CampaignRecord[] } {
  const metrics: MetricPoint[] = [];
  const campaigns = new Map<string, CampaignRecord>();
  for (const row of rows) {
    const meta = row.metadata ?? {};
    const id = String(meta.campaignId ?? meta.id ?? '');
    if (!id) continue;
    let rate: number | null = null;
    for (const d of row.granularity ?? row.days ?? []) {
      if (!d.date) continue;
      rate ??= usdMultiplier(d.localSpend?.currency, config.fxRateToUsd, `Apple Ads account ${config.adAccountId}`);
      const base = { date: d.date.slice(0, 10), mode: 'set' as const, source: 'apple-ads', campaignId: id, platform: 'ios' as const };
      metrics.push({ ...base, metric: 'spend', value: cents(toNumber(d.localSpend?.amount) * rate) });
      metrics.push({ ...base, metric: 'impressions', value: toNumber(d.impressions) });
      metrics.push({ ...base, metric: 'clicks', value: toNumber(d.taps) });
      metrics.push({ ...base, metric: 'ad_installs', value: toNumber(d[config.installMetric] ?? d.installs) });
    }
    const budget: Money | undefined = meta.dailyBudget ?? meta.dailyBudgetAmount;
    const budgetRate = budget?.currency ? usdMultiplier(budget.currency, config.fxRateToUsd, 'Apple Ads budget') : (rate ?? 1);
    const raw = meta.displayStatus ?? meta.campaignStatus ?? meta.systemStatus ?? meta.servingStatus;
    campaigns.set(id, {
      externalId: id,
      name: String(meta.campaignName ?? meta.name ?? id),
      status: statusOf(raw),
      rawStatus: raw,
      objective: meta.adChannelType ?? meta.supplySources?.[0],
      dailyBudget: budget ? cents(toNumber((budget as any).value ?? budget.amount) * budgetRate) : null,
      lifetimeBudget: null,
    });
  }
  return { metrics, campaigns: [...campaigns.values()] };
}

async function report(
  f: typeof fetch,
  token: string,
  adAccountId: string,
  from: string,
  to: string,
  signal?: AbortSignal,
): Promise<ReportRow[]> {
  const rows: ReportRow[] = [];
  const limit = 1000;
  for (let offset = 0; ; offset += limit) {
    const res = await f(`${API}/reports/apps/campaigns/query`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'X-AP-Context': `adAccountId=${adAccountId}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        startTime: from,
        endTime: to,
        granularity: 'DAILY',
        timeZone: 'UTC',
        returnRecordsWithNoMetrics: false,
        returnRowTotals: false,
        returnGrandTotals: false,
        selector: {
          orderBy: [{ field: 'localSpend', sortOrder: 'DESCENDING' }],
          pagination: { offset, limit },
        },
      }),
      signal,
    });
    if (res.status === 429) {
      throw new ConnectorError(`Apple Ads rate limit; retry after ${res.headers.get('retry-after') ?? '?'}s`, 429);
    }
    if (!res.ok) throw await readError(res, 'Apple Ads API');
    const page = extractRows(await res.json());
    rows.push(...page);
    if (page.length < limit) return rows;
  }
}

export const appleAds = defineConnector({
  id: 'apple-ads',
  category: 'ads',
  name: 'Apple Ads',
  description:
    'Daily spend, impressions, taps and installs per App Store campaign from the Apple Ads Platform API, plus campaign status and budgets. Beta: verify numbers against the Apple Ads dashboard.',
  docsUrl: 'https://developer.apple.com/documentation/apple-ads-platform-api',
  capabilities: ['read:metrics', 'read:campaigns'],
  scope: 'app',
  lookbackDays: 7,
  backfillDays: 30,
  credentialsSchema,
  configSchema,

  async testConnection({ credentials, config, fetch: f, signal }) {
    const token = await accessToken(f, credentials, signal);
    const res = await f(`${API}/acls`, {
      headers: { Authorization: `Bearer ${token}`, 'X-AP-Context': `adAccountId=${config.adAccountId}` },
      signal,
    });
    if (!res.ok) throw await readError(res, 'Apple Ads API');
  },

  async sync({ credentials, config, range, fetch: f, signal, logger }) {
    const token = await accessToken(f, credentials, signal);
    // A one-day window returns totals instead of daily rows, so always ask for at least two days.
    const from = range.from === range.to ? addDays(range.from, -1) : range.from;
    const rows: ReportRow[] = [];
    // DAILY granularity is capped at 90 days per request.
    for (const w of chunkRange({ from, to: range.to }, 90)) {
      rows.push(...(await report(f, token, config.adAccountId, w.from, w.to, signal)));
    }
    const out = mapReport(rows, config);
    logger.info('apple-ads sync', { adAccountId: config.adAccountId, rows: rows.length, campaigns: out.campaigns.length });
    return out;
  },
});

export default appleAds;
