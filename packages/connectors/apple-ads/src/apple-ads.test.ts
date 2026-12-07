import { generateKeyPairSync, verify } from 'node:crypto';
import { silentLogger } from '@orbitry/connector-sdk';
import { describe, expect, it } from 'vitest';
import { appleAds, clientSecret, extractRows, mapReport } from './index';

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const credentials = {
  clientId: 'SEARCHADS.abc-123',
  teamId: 'SEARCHADS.abc-123',
  keyId: 'key-123',
  privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
};
const config = appleAds.configSchema.parse({ adAccountId: '4242' });

const row = {
  metadata: { campaignId: 77, campaignName: 'Brand – US', displayStatus: 'RUNNING', dailyBudget: { amount: '50', currency: 'USD' } },
  granularity: [
    { date: '2026-12-01', localSpend: { amount: '12.34', currency: 'USD' }, impressions: 900, taps: 60, totalInstalls: 20, tapInstalls: 15 },
  ],
};

describe('apple-ads', () => {
  it('signs an ES256 client secret Apple can verify', () => {
    const jwt = clientSecret(credentials, 1_800_000_000);
    const [h, p, s] = jwt.split('.');
    expect(JSON.parse(Buffer.from(h!, 'base64url').toString())).toMatchObject({ alg: 'ES256', kid: 'key-123' });
    expect(JSON.parse(Buffer.from(p!, 'base64url').toString())).toMatchObject({
      sub: credentials.clientId,
      aud: 'https://appleid.apple.com',
      exp: 1_800_003_600,
    });
    expect(verify('sha256', Buffer.from(`${h}.${p}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s!, 'base64url'))).toBe(true);
  });

  it('reads both the v1 and the v5 envelope', () => {
    expect(extractRows({ result: { rows: [row] } })).toHaveLength(1);
    expect(extractRows({ data: { reportingDataResponse: { row: [row] } } })).toHaveLength(1);
    expect(extractRows({ result: {} })).toEqual([]);
  });

  it('maps rows to metrics and campaigns', () => {
    const { metrics, campaigns } = mapReport([row], config);
    const v = (m: string) => metrics.find((x) => x.metric === m)?.value;
    expect([v('spend'), v('impressions'), v('clicks'), v('ad_installs')]).toEqual([12.34, 900, 60, 20]);
    expect(metrics[0]).toMatchObject({ platform: 'ios', campaignId: '77', source: 'apple-ads' });
    expect(campaigns).toEqual([expect.objectContaining({ externalId: '77', name: 'Brand – US', status: 'active', dailyBudget: 50 })]);
    expect(mapReport([row], appleAds.configSchema.parse({ adAccountId: '1', installMetric: 'tapInstalls' })).metrics.find((m) => m.metric === 'ad_installs')?.value).toBe(15);
  });

  it('calls the token endpoint and the v1 report with the account context', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const f = (async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      if (String(url).startsWith('https://appleid.apple.com')) return Response.json({ access_token: 'tok' });
      return Response.json({ result: { rows: [row] } });
    }) as typeof fetch;
    const res = await appleAds.sync!({ credentials, config, range: { from: '2026-12-01', to: '2026-12-01' }, fetch: f, logger: silentLogger });
    expect(res.metrics.length).toBe(4);
    const tokenBody = new URLSearchParams(String(calls[0]!.init!.body));
    expect(tokenBody.get('grant_type')).toBe('client_credentials');
    expect(tokenBody.get('scope')).toBe('searchadsorg');
    const report = calls[1]!;
    expect(report.url).toBe('https://api.ads.apple.com/v1/reports/apps/campaigns/query');
    expect(new Headers(report.init!.headers).get('x-ap-context')).toBe('adAccountId=4242');
    expect(JSON.parse(String(report.init!.body))).toMatchObject({ startTime: '2026-11-30', endTime: '2026-12-01', granularity: 'DAILY' });
  });
});
