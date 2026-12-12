import { silentLogger } from '@orbitry/connector-sdk';
import { mapEvent as adaptyEvent } from '@orbitry/connector-adapty';
import { admob, mapNetworkReport } from '@orbitry/connector-admob';
import { applovinAds, mapAdvertiserRows } from '@orbitry/connector-applovin-ads';
import { applovinMax, mapMaxRows } from '@orbitry/connector-applovin-max';
import { parsePayload } from '@orbitry/connector-custom';
import { hardal, mapCommerce, mapOverview } from '@orbitry/connector-hardal';
import { mapSeries } from '@orbitry/connector-mixpanel';
import { mapStats, offsetOn, snapchatAds } from '@orbitry/connector-snapchat-ads';
import { mapTransactions } from '@orbitry/connector-stripe';
import { mapAcquisitions, unityAds } from '@orbitry/connector-unity-ads';
import { afterEach, describe, expect, it } from 'vitest';
import { setup } from './helpers';

let t: Awaited<ReturnType<typeof setup>> | undefined;
afterEach(async () => {
  await t?.close();
  t = undefined;
});

const today = () => new Date().toISOString().slice(0, 10);
const yesterday = () => new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
const range = () => ({ from: yesterday(), to: yesterday() });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const sum = (pts: { metric: string; value: number }[], metric: string) => pts.filter((p) => p.metric === metric).reduce((a, p) => a + p.value, 0);

describe('AppLovin MAX', () => {
  it('sums revenue and impressions per day, platform and country', () => {
    const pts = mapMaxRows([
      { day: '2026-12-01', package_name: 'com.a', platform: 'android', country: 'us', estimated_revenue: '1.25', impressions: '1000' },
      { day: '2026-12-01', package_name: 'com.b', platform: 'fireos', country: 'us', estimated_revenue: '0.75', impressions: '500' },
      { day: '2026-12-01', package_name: 'com.a', platform: 'ios', country: 'gb', estimated_revenue: '2', impressions: '10' },
    ]);
    const us = pts.filter((p) => p.country === 'US' && p.platform === 'android');
    expect(us.find((p) => p.metric === 'ad_revenue')?.value).toBe(2);
    expect(us.find((p) => p.metric === 'ad_impressions')?.value).toBe(1500);
    expect(sum(pts, 'ad_revenue')).toBe(4);
  });

  it('calls maxReport with the report key and package filter, inside the 45-day window', async () => {
    const urls: URL[] = [];
    const f = (async (u: URL) => (urls.push(new URL(u)), json({ code: 200, results: [{ day: yesterday(), platform: 'ios', country: 'us', estimated_revenue: '3.5', impressions: '7' }], count: 1 }))) as unknown as typeof fetch;
    const res = await applovinMax.sync!({ credentials: { reportKey: 'k'.repeat(30) }, config: { packageName: 'com.a' }, range: { from: '2020-01-01', to: yesterday() }, fetch: f, logger: silentLogger });
    expect(sum(res.metrics, 'ad_revenue')).toBe(3.5 * urls.length);
    expect(urls[0]!.pathname).toBe('/maxReport');
    expect(urls[0]!.searchParams.get('filter_package_name')).toBe('com.a');
    expect(urls[0]!.searchParams.get('start')! > '2020-01-01').toBe(true);
  });

  it('explains a wrong key', async () => {
    const f = (async () => new Response('no', { status: 401 })) as unknown as typeof fetch;
    await expect(applovinMax.testConnection!({ credentials: { reportKey: 'k'.repeat(30) }, config: {}, fetch: f, logger: silentLogger })).rejects.toThrow(/Report Key/);
  });
});

describe('AppLovin Ads', () => {
  it('maps cost and conversions per campaign', async () => {
    const out = mapAdvertiserRows([
      { day: '2026-12-01', campaign: 'Launch US', campaign_id_external: 'c1', platform: 'ios', country: 'us', impressions: '1000', clicks: '20', conversions: '5', cost: '12.5' },
    ]);
    expect(out.campaigns).toEqual([{ externalId: 'c1', name: 'Launch US', status: 'other' }]);
    expect(out.metrics.find((m) => m.metric === 'spend')).toMatchObject({ value: 12.5, campaignId: 'c1', country: 'US', platform: 'ios' });
    expect(sum(out.metrics, 'ad_installs')).toBe(5);

    const urls: URL[] = [];
    const f = (async (u: URL) => (urls.push(new URL(u)), json({ code: 200, results: [] }))) as unknown as typeof fetch;
    await applovinAds.sync!({ credentials: { reportKey: 'k'.repeat(30) }, config: {}, range: range(), fetch: f, logger: silentLogger });
    expect(urls[0]!.searchParams.get('report_type')).toBe('advertiser');
  });
});

describe('AdMob', () => {
  it('reads the network report stream in micros', () => {
    const pts = mapNetworkReport([
      { header: { localizationSettings: { currencyCode: 'USD' } } },
      { row: { dimensionValues: { DATE: { value: '20261201' }, PLATFORM: { value: 'iOS' }, COUNTRY: { value: 'US' } }, metricValues: { ESTIMATED_EARNINGS: { microsValue: '6500000' }, IMPRESSIONS: { integerValue: '3440' } } } },
      { row: { dimensionValues: { DATE: { value: '20261201' }, PLATFORM: { value: 'Android' }, COUNTRY: { value: 'US' } }, metricValues: { ESTIMATED_EARNINGS: { microsValue: 1500000 }, IMPRESSIONS: { integerValue: 10 } } } },
      { footer: { matchingRowCount: 2 } },
    ]);
    expect(pts.find((p) => p.platform === 'ios' && p.metric === 'ad_revenue')).toMatchObject({ date: '2026-12-01', value: 6.5 });
    expect(sum(pts, 'ad_revenue')).toBe(8);
    expect(sum(pts, 'ad_impressions')).toBe(3450);
  });

  it('refreshes the token, then posts a USD report filtered to the app', async () => {
    const calls: { url: string; body?: string }[] = [];
    const f = (async (u: string | URL, init?: RequestInit) => {
      calls.push({ url: String(u), body: init?.body as string });
      return String(u).includes('oauth2') ? json({ access_token: 'at' }) : json([{ header: { localizationSettings: { currencyCode: 'USD' } } }, { footer: {} }]);
    }) as unknown as typeof fetch;
    await admob.sync!({
      credentials: { clientId: 'client-id-123', clientSecret: 'secret', refreshToken: 'refresh-token' },
      config: { publisherId: 'pub-1234567890123456', appId: 'ca-app-pub-1234567890123456~1234567890' },
      range: range(),
      fetch: f,
      logger: silentLogger,
    });
    expect(calls[1]!.url).toBe('https://admob.googleapis.com/v1/accounts/pub-1234567890123456/networkReport:generate');
    const spec = JSON.parse(calls[1]!.body!).reportSpec;
    expect(spec.localizationSettings.currencyCode).toBe('USD');
    expect(spec.dimensionFilters[0].matchesAny.values).toEqual(['ca-app-pub-1234567890123456~1234567890']);
  });
});

describe('Unity Ads', () => {
  it('maps starts to impressions and keeps campaigns', async () => {
    const out = mapAcquisitions([{ timestamp: '2026-12-01T00:00:00.000Z', campaignId: 'u1', campaignName: 'Global', country: 'de', platform: 'android', starts: 900, clicks: 30, installs: 9, spend: 18.2 }]);
    expect(out.metrics.find((m) => m.metric === 'impressions')).toMatchObject({ value: 900, country: 'DE', campaignId: 'u1' });
    expect(out.campaigns[0]!.name).toBe('Global');

    let req: { url: URL; auth: string } | undefined;
    const f = (async (u: URL, init: RequestInit) => {
      req = { url: new URL(u), auth: (init.headers as Record<string, string>).authorization ?? '' };
      return new Response(null, { status: 204 });
    }) as unknown as typeof fetch;
    const res = await unityAds.sync!({ credentials: { keyId: 'key-id-1', secretKey: 'secret-1' }, config: { organizationId: '5772916123937' }, range: { from: '2026-12-01', to: '2026-12-02' }, fetch: f, logger: silentLogger });
    expect(res.metrics).toEqual([]);
    expect(req!.url.searchParams.get('end')).toBe('2026-12-03T00:00:00Z');
    expect(req!.auth).toBe(`Basic ${Buffer.from('key-id-1:secret-1').toString('base64')}`);
  });
});

describe('Snapchat Ads', () => {
  it('turns micro-currency into dollars and swipes into clicks', () => {
    const pts = mapStats(
      { timeseries_stats: [{ timeseries_stat: { breakdown_stats: { campaign: [{ id: 'c9', timeseries: [{ start_time: '2026-12-01T00:00:00.000-08:00', stats: { spend: 123450000, impressions: 10, swipes: 3, total_installs: 2 } }] }] } } }] },
      1,
    );
    expect(pts.find((p) => p.metric === 'spend')).toMatchObject({ value: 123.45, campaignId: 'c9', date: '2026-12-01' });
    expect(sum(pts, 'clicks')).toBe(3);
  });

  it('starts days at midnight in the ad account time zone', async () => {
    expect(offsetOn('2026-07-01', 'America/Los_Angeles')).toBe('-07:00');
    expect(offsetOn('2026-12-01', 'America/Los_Angeles')).toBe('-08:00');
    expect(offsetOn('2026-12-01', 'UTC')).toBe('+00:00');
    const urls: URL[] = [];
    const f = (async (u: string | URL) => {
      const url = new URL(String(u));
      urls.push(url);
      if (url.host === 'accounts.snapchat.com') return json({ access_token: 'at', expires_in: 3600 });
      if (url.pathname.endsWith('/campaigns')) return json({ campaigns: [{ campaign: { id: 'c9', name: 'UA', status: 'ACTIVE', daily_budget_micro: 50000000 } }] });
      if (url.pathname.endsWith('/stats')) return json({ timeseries_stats: [] });
      return json({ adaccounts: [{ adaccount: { timezone: 'Europe/Istanbul', currency: 'USD' } }] });
    }) as unknown as typeof fetch;
    const res = await snapchatAds.sync!({
      credentials: { clientId: 'client', clientSecret: 'secret', refreshToken: 'refresh-token-1' },
      config: { adAccountId: '8adc3db7-8148-4fbf-999c-8d2266369d74' },
      range: { from: '2026-12-01', to: '2026-12-01' },
      fetch: f,
      logger: silentLogger,
    });
    expect(res.campaigns).toEqual([expect.objectContaining({ externalId: 'c9', status: 'active', dailyBudget: 50 })]);
    const stats = urls.find((u) => u.pathname.endsWith('/stats'))!;
    expect(stats.searchParams.get('start_time')).toBe('2026-12-01T00:00:00.000+03:00');
    expect(stats.searchParams.get('end_time')).toBe('2026-12-02T00:00:00.000+03:00');
  });
});

describe('Adapty', () => {
  it('maps events to counts and revenue', () => {
    const at = '2026-12-01T10:00:00Z';
    const ev = (event_type: string, props: Record<string, unknown> = {}) => adaptyEvent({ event_type, event_datetime: at, event_properties: { store: 'app_store', store_country: 'us', price_usd: 9.99, ...props } });
    expect(ev('trial_started')).toEqual([expect.objectContaining({ metric: 'trials_started', value: 1, platform: 'ios', country: 'US', mode: 'increment' })]);
    expect(sum(ev('subscription_renewed'), 'revenue')).toBe(9.99);
    expect(ev('subscription_started', { store: 'play_store', price_usd: 0 }).map((p) => p.metric)).toEqual(['new_subscriptions']);
    expect(sum(ev('subscription_refunded'), 'revenue')).toBe(-9.99);
    expect(ev('access_level_updated')).toEqual([]);
  });

  it('accepts the verification ping, checks the header and drops duplicates', async () => {
    t = await setup();
    await t.req('POST', '/v1/auth/signup', { email: 'a@b.co', password: '12345678' });
    const app = (await t.req('POST', '/v1/apps', { name: 'Habit' })).json;
    const con = (await t.req('POST', '/v1/connections', { provider: 'adapty', appId: app.id, credentials: { authorization: 'super-secret-value' }, test: false })).json;
    const hook = (body: unknown, auth = 'super-secret-value') => t!.req('POST', `/webhooks/${con.id}`, body, { authorization: auth });

    expect((await hook({})).status).toBe(200);
    expect((await hook({}, 'wrong-value')).status).toBe(401);
    const event = { event_type: 'subscription_renewed', event_datetime: `${yesterday()}T10:00:00Z`, event_properties: { profile_event_id: 'pe1', store: 'app_store', price_usd: 4.99, environment: 'Production' } };
    expect((await hook(event)).json).toEqual({ accepted: 1, duplicates: 0 });
    expect((await hook(event)).json).toEqual({ accepted: 0, duplicates: 1 });
    const sandbox = { ...event, event_properties: { ...event.event_properties, profile_event_id: 'pe2', environment: 'Sandbox' } };
    await hook(sandbox);
    const q = await t.req('POST', '/v1/metrics/query', { metrics: ['revenue', 'renewals'], from: yesterday(), to: yesterday(), appIds: [app.id] });
    expect(q.json.data[0].metrics).toMatchObject({ revenue: 4.99, renewals: 1 });
  });
});

describe('Mixpanel, Stripe and Hardal', () => {
  it('reads Mixpanel segmentation values', () => {
    const pts = mapSeries({ data: { series: ['2026-12-01'], values: { $ae_session: { '2026-12-01': 420 } } } }, 'active_users');
    expect(pts).toEqual([{ date: '2026-12-01', metric: 'active_users', value: 420, mode: 'set', source: 'mixpanel' }]);
  });

  it('nets Stripe refunds out of revenue and handles zero-decimal currencies', () => {
    const day = Date.parse('2026-12-01T12:00:00Z') / 1000;
    const pts = mapTransactions([
      { id: 't1', amount: 1999, currency: 'usd', created: day, type: 'charge' },
      { id: 't2', amount: 999, currency: 'usd', created: day, type: 'payment' },
      { id: 't3', amount: -999, currency: 'usd', created: day, type: 'refund' },
      { id: 't4', amount: 5, currency: 'usd', created: day, type: 'stripe_fee' },
    ]);
    expect(sum(pts, 'revenue')).toBe(19.99);
    expect(sum(pts, 'purchases')).toBe(2);
    expect(sum(pts, 'refund_amount')).toBe(9.99);
    expect(sum(mapTransactions([{ id: 'j', amount: 1000, currency: 'jpy', created: day, type: 'charge' }], 0.0067), 'revenue')).toBe(6.7);
    expect(() => mapTransactions([{ id: 'e', amount: 100, currency: 'eur', created: day, type: 'charge' }])).toThrow(/fxRateToUsd/);
  });

  it('reads Hardal sessions and commerce, and checks the tenant', async () => {
    expect(mapOverview({ timeSeries: [{ date: '2026-12-01', sessions: 50 }] })).toEqual([{ date: '2026-12-01', metric: 'sessions', value: 50, mode: 'set', source: 'hardal' }]);
    const com = mapCommerce({ currency: 'USD', rows: [{ date: '2026-12-01', channel: 'paid', orders: 2, revenue: 30 }, { date: '2026-12-01', channel: 'organic', orders: 1, revenue: null }] }, 1);
    expect(sum(com, 'purchases')).toBe(3);
    expect(sum(com, 'revenue')).toBe(30);

    const tenant = '0b5f7d1e-1a2b-4c3d-8e9f-001122334455';
    const f = (async (u: URL) => {
      const url = new URL(u);
      if (url.pathname === '/v1/workspace/access') return json({ success: true, data: { tenants: [{ id: 'other' }] } });
      return json({ success: false, error: { code: 'tenant-not-granted', message: 'no' } }, 403);
    }) as unknown as typeof fetch;
    const ctx = { credentials: { apiKey: 'h'.repeat(20) }, config: { tenantId: tenant, includeCommerce: true }, fetch: f, logger: silentLogger };
    await expect(hardal.testConnection!(ctx)).rejects.toThrow(/cannot read that tenant/);
    await expect(hardal.sync!({ ...ctx, range: range() })).rejects.toThrow(/cannot read that tenant/);
  });
});

describe('Custom source', () => {
  it('parses JSON rows, long CSV and wide CSV', () => {
    expect(parsePayload(JSON.stringify({ rows: [{ date: '2026-12-01', metric: 'spend', value: 12, source: 'moloco', campaign: 'c1', country: 'us' }] }), 'custom')).toEqual([
      { date: '2026-12-01', metric: 'spend', value: 12, mode: 'set', platform: 'all', country: 'US', source: 'moloco', campaignId: 'c1' },
    ]);
    expect(parsePayload('date,metric,value,platform\n2026-12-01,installs,40,ios\n', 'ironsource')).toMatchObject([{ metric: 'installs', value: 40, platform: 'ios', source: 'ironsource' }]);
    const wide = parsePayload('﻿Date;Ad_Revenue;Spend\n2026-12-01;12,5;3\n', 'custom');
    expect(wide.map((p) => p.metric).sort()).toEqual(['ad_revenue', 'spend']);
    expect(() => parsePayload('date,metric,value\n2026-12-01,dollars,4\n', 'x')).toThrow(/unknown metric "dollars"/);
    expect(() => parsePayload('day,revenue\n2026-12-01,4\n', 'x')).toThrow(/"date" column/);
  });

  it('takes pushes by webhook and CSV uploads from the app page, once each', async () => {
    t = await setup();
    await t.req('POST', '/v1/auth/signup', { email: 'a@b.co', password: '12345678' });
    const app = (await t.req('POST', '/v1/apps', { name: 'Habit' })).json;
    const token = 'tok_' + 'x'.repeat(30);
    const con = (await t.req('POST', '/v1/connections', { provider: 'custom', appId: app.id, credentials: { token }, config: { source: 'moloco' }, test: false })).json;
    expect(con.webhookUrl).toBe(`https://orbitry.test/webhooks/${con.id}`);

    const body = { rows: [{ date: yesterday(), metric: 'spend', value: 25 }] };
    expect((await t.req('POST', `/webhooks/${con.id}`, body, { authorization: 'Bearer nope-nope-nope-nope-nope-nope' })).status).toBe(401);
    expect((await t.req('POST', `/webhooks/${con.id}`, body, { authorization: `Bearer ${token}` })).json).toEqual({ accepted: 1, duplicates: 0 });

    const csv = `date,installs,ad_revenue\n${yesterday()},40,7.5\n`;
    expect((await t.req('POST', `/v1/connections/${con.id}/import`, csv, { 'content-type': 'text/csv' })).json).toEqual({ accepted: 1, duplicates: 0 });
    expect((await t.req('POST', `/v1/connections/${con.id}/import`, csv, { 'content-type': 'text/csv' })).json).toEqual({ accepted: 0, duplicates: 1 });
    expect((await t.req('POST', `/v1/connections/${con.id}/import`, 'date,metric,value\nbad,spend,1\n', { 'content-type': 'text/csv' })).status).toBe(400);

    const q = await t.req('POST', '/v1/metrics/query', { metrics: ['spend', 'installs', 'ad_revenue'], from: yesterday(), to: today(), appIds: [app.id] });
    expect(q.json.data[0].metrics).toMatchObject({ spend: 25, installs: 40, ad_revenue: 7.5 });
    const list = (await t.req('GET', '/v1/connections')).json.data;
    expect(list.find((c: { id: string }) => c.id === con.id).lastSyncedAt).toBeTruthy();
  });
});
