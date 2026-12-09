import { generateKeyPairSync } from 'node:crypto';
import { silentLogger } from '@orbitry/connector-sdk';
import { describe, expect, it } from 'vitest';
import { adjust, mapAdjustRows } from '../packages/connectors/adjust/src/index';
import { amplitude } from '../packages/connectors/amplitude/src/index';
import { ga4, mapReport } from '../packages/connectors/ga4/src/index';
import { buildQuery, mapHogqlResults, posthog } from '../packages/connectors/posthog/src/index';

const range = { from: '2026-12-01', to: '2026-12-02' };

describe('adjust', () => {
  it('maps rows to attributed installs and calls the report service', async () => {
    const points = mapAdjustRows([
      { day: '2026-12-01', country_code: 'us', os_name: 'ios', network: 'Meta Installs', campaign: 'US Launch', installs: '40' },
      { day: '2026-12-01', country_code: 'us', os_name: 'ios', network: 'Meta Installs', campaign: 'US Launch', installs: 2 },
      { day: '2026-12-01', country_code: 'zz', os_name: 'android', network: 'Organic', campaign: 'unknown', installs: '9' },
    ]);
    expect(points).toEqual([
      { date: '2026-12-01', metric: 'attributed_installs', value: 42, mode: 'set', platform: 'ios', country: 'US', source: 'adjust:meta_installs', campaignId: 'US Launch' },
      { date: '2026-12-01', metric: 'attributed_installs', value: 9, mode: 'set', platform: 'android', country: 'ZZ', source: 'adjust:organic', campaignId: '' },
    ]);
    const urls: URL[] = [];
    const f = (async (u: URL) => {
      urls.push(new URL(String(u)));
      return Response.json({ rows: [] });
    }) as unknown as typeof fetch;
    await adjust.sync!({ credentials: { apiToken: 'adj-token-123' }, config: { appToken: 'abc123def456' }, range, fetch: f, logger: silentLogger });
    expect(urls[0]!.searchParams.get('date_period')).toBe('2026-12-01:2026-12-02');
    expect(urls[0]!.searchParams.get('app_token__in')).toBe('abc123def456');
  });
});

describe('posthog', () => {
  it('queries HogQL and maps actives and sessions', async () => {
    expect(buildQuery('2026-12-01', '2026-12-02', "properties.$app_namespace = 'x'")).toContain("AND (properties.$app_namespace = 'x')");
    let sent: any;
    const f = (async (_u: string, init: RequestInit) => {
      sent = JSON.parse(String(init.body));
      return Response.json({ results: [['2026-12-01', 'ios', 'TR', 120, 300], ['2026-12-01', 'all', null, 5, 0]] });
    }) as unknown as typeof fetch;
    const config = posthog.configSchema.parse({ projectId: '42' });
    const res = await posthog.sync!({ credentials: { personalApiKey: 'phx_1234567890' }, config, range, fetch: f, logger: silentLogger });
    expect(sent.query.kind).toBe('HogQLQuery');
    expect(res.metrics).toEqual([
      { date: '2026-12-01', mode: 'set', platform: 'ios', country: 'TR', source: 'posthog', metric: 'active_users', value: 120 },
      { date: '2026-12-01', mode: 'set', platform: 'ios', country: 'TR', source: 'posthog', metric: 'sessions', value: 300 },
      { date: '2026-12-01', mode: 'set', platform: 'all', country: 'ZZ', source: 'posthog', metric: 'active_users', value: 5 },
    ]);
    expect(mapHogqlResults([['bad', 'ios', 'US', 1, 1]])).toEqual([]);
  });
});

describe('amplitude', () => {
  it('reads active and new users with basic auth and the EU host', async () => {
    const calls: { url: string; auth: string | null }[] = [];
    const f = (async (u: string, init: RequestInit) => {
      calls.push({ url: u, auth: new Headers(init.headers).get('authorization') });
      return Response.json({ data: { series: [[10, 12]], xValues: ['2026-12-01', '2026-12-02'] } });
    }) as unknown as typeof fetch;
    const res = await amplitude.sync!({ credentials: { apiKey: 'key-1234567890', secretKey: 'sec-1234567890' }, config: { region: 'eu' }, range, fetch: f, logger: silentLogger });
    expect(calls[0]!.url).toBe('https://analytics.eu.amplitude.com/api/2/users?start=20261201&end=20261202&m=active&i=1');
    expect(calls[0]!.auth).toBe(`Basic ${Buffer.from('key-1234567890:sec-1234567890').toString('base64')}`);
    expect(res.metrics.filter((m) => m.metric === 'new_users').map((m) => m.value)).toEqual([10, 12]);
  });
});

describe('ga4', () => {
  it('maps runReport rows and merges web rows', async () => {
    const rows = [
      { dimensionValues: [{ value: '20261201' }, { value: 'iOS' }, { value: 'US' }], metricValues: [{ value: '100' }, { value: '20' }, { value: '150' }] },
      { dimensionValues: [{ value: '20261201' }, { value: 'web' }, { value: '(not set)' }], metricValues: [{ value: '3' }, { value: '1' }, { value: '4' }] },
      { dimensionValues: [{ value: '20261201' }, { value: 'web' }, { value: '(not set)' }], metricValues: [{ value: '2' }, { value: '0' }, { value: '2' }] },
    ];
    const pts = mapReport(rows);
    expect(pts.find((p) => p.platform === 'ios' && p.metric === 'sessions')?.value).toBe(150);
    expect(pts.find((p) => p.platform === 'all' && p.metric === 'active_users')).toMatchObject({ value: 5, country: 'ZZ', date: '2026-12-01' });

    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const sa = JSON.stringify({ client_email: 'ga@p.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() });
    let body: any;
    const f = (async (u: string, init: RequestInit) => {
      if (u.includes('oauth2')) return Response.json({ access_token: 'ya29' });
      body = JSON.parse(String(init.body));
      return Response.json({ rows, rowCount: 3 });
    }) as unknown as typeof fetch;
    const res = await ga4.sync!({ credentials: { serviceAccountJson: sa }, config: { propertyId: '123', streamFilter: 'Habits iOS' }, range, fetch: f, logger: silentLogger });
    expect(body.dimensionFilter.filter).toEqual({ fieldName: 'streamName', stringFilter: { matchType: 'EXACT', value: 'Habits iOS' } });
    expect(res.metrics).toHaveLength(6);
  });
});
