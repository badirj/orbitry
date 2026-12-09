import { afterEach, describe, expect, it } from 'vitest';
import { parseReferrer, skanSignedString, verifySkanPostback } from '../packages/core/src/services/attribution';
import { setup } from './helpers';

let t: Awaited<ReturnType<typeof setup>>;
afterEach(async () => t?.close());

// Apple's documented, signed SKAdNetwork 4 examples ("Verifying an install-validation postback").
const APPLE_FINE = {
  version: '4.0',
  'ad-network-id': 'com.example',
  'source-identifier': '5239',
  'app-id': 525463029,
  'transaction-id': '6aafb7a5-0170-41b5-bbe4-fe71dedf1e30',
  redownload: false,
  'source-domain': 'example.com',
  'fidelity-type': 1,
  'did-win': true,
  'conversion-value': 63,
  'postback-sequence-index': 0,
  'attribution-signature': 'MEUCIGRmSMrqedNu6uaHyhVcifs118R5z/AB6cvRaKrRRHWRAiEAv96ne3dKQ5kJpbsfk4eYiePmrZUU6sQmo+7zfP/1Bxo=',
};
const APPLE_COARSE = {
  version: '4.0',
  'ad-network-id': 'com.example',
  'source-identifier': '39',
  'app-id': 525463029,
  'transaction-id': '6aafb7a5-0170-41b5-bbe4-fe71dedf1e31',
  redownload: false,
  'source-domain': 'example.com',
  'fidelity-type': 1,
  'did-win': true,
  'coarse-conversion-value': 'high',
  'postback-sequence-index': 0,
  'attribution-signature': 'MEUCIQD4rX6eh38qEhuUKHdap345UbmlzA7KEZ1bhWZuYM8MJwIgMnyiiZe6heabDkGwOaKBYrUXQhKtF3P/ERHqkR/XpuA=',
};

describe('SKAdNetwork verification', () => {
  it("verifies Apple's signed examples and rejects tampering", () => {
    expect(skanSignedString(APPLE_FINE)).toBe(
      ['4.0', 'com.example', '5239', '525463029', '6aafb7a5-0170-41b5-bbe4-fe71dedf1e30', 'false', 'example.com', '1', 'true', '0'].join('\u2063'),
    );
    expect(verifySkanPostback(APPLE_FINE)).toBe(true);
    expect(verifySkanPostback(APPLE_COARSE)).toBe(true);
    // conversion-value is not signed; changing a signed field breaks it.
    expect(verifySkanPostback({ ...APPLE_FINE, 'conversion-value': 1 })).toBe(true);
    expect(verifySkanPostback({ ...APPLE_FINE, 'source-identifier': '5240' })).toBe(false);
    expect(verifySkanPostback({ ...APPLE_FINE, 'attribution-signature': 'bm9wZQ==' })).toBe(false);
  });

  it('parses Play referrers', () => {
    expect(parseReferrer('utm_source=google-play&utm_medium=organic')).toMatchObject({ source: undefined });
    expect(parseReferrer('utm_source=tiktok_bio&utm_campaign=launch&orb_click=clk_1')).toEqual({ clickId: 'clk_1', gclid: undefined, source: 'tiktok_bio', campaign: 'launch' });
    expect(parseReferrer('gclid=abc&utm_campaign=x').gclid).toBe('abc');
  });
});

describe('MMP-lite end to end', () => {
  async function bootstrap(fetchFn?: typeof fetch) {
    t = await setup({ fetch: fetchFn });
    await t.req('POST', '/v1/auth/signup', { email: 'owner@studio.dev', password: '12345678' });
    const app = await t.req('POST', '/v1/apps', {
      name: 'Habits',
      iosBundleId: 'com.example.habits',
      iosAppStoreId: '525463029',
      iosTeamId: 'ABCDE12345',
      androidPackage: 'com.example.habits',
      androidCertSha256: ['14:6d:e9:83:c5:73:06:50:d8:ee:b9:95:2f:34:fc:64:16:a0:83:42:e6:1d:be:a8:8a:04:96:b2:3f:cf:44:e5'],
    });
    expect(app.status).toBe(201);
    const sdk = await t.req('GET', `/v1/apps/${app.json.id}/sdk`);
    return { appId: app.json.id as string, key: sdk.json.ingestKey as string, sdk: sdk.json };
  }

  it('matches an Android install to the exact link click and hands over the deep link', async () => {
    const { appId, key, sdk } = await bootstrap();
    expect(key).toMatch(/^orbp_/);
    expect(sdk.ios.infoPlist.NSAdvertisingAttributionReportEndpoint).toBe('https://orbitry.test');
    const link = await t.req('POST', '/v1/links', { appId, name: 'TikTok bio', source: 'TikTok Bio', campaign: 'launch', deepLinkPath: '/paywall?offer=launch', slug: 'habits-tt' });
    expect(link.json.url).toBe('https://orbitry.test/l/habits-tt');

    const android = await t.app.request('/l/habits-tt', { headers: { 'user-agent': 'Mozilla/5.0 (Linux; Android 15; Pixel 9)' } });
    expect(android.status).toBe(302);
    const play = new URL(android.headers.get('location')!);
    expect(play.hostname).toBe('play.google.com');
    const referrer = play.searchParams.get('referrer')!;
    expect(referrer).toMatch(/orb_click=clk_/);
    const ios = await t.app.request('/l/habits-tt', { headers: { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' } });
    expect(ios.headers.get('location')).toBe('https://apps.apple.com/app/id525463029');

    const install = async (body: object) => (await t.app.request('/sdk/v1/install', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json() as any;
    const first = await install({ ingestKey: key, platform: 'android', deviceId: 'appset-0001-aaaa', installReferrer: referrer, country: 'tr' });
    expect(first).toMatchObject({ firstOpen: true, matchType: 'link_click', source: 'tiktok_bio', campaign: 'launch', deepLinkPath: '/paywall?offer=launch' });
    const again = await install({ ingestKey: key, platform: 'android', deviceId: 'appset-0001-aaaa', installReferrer: referrer });
    expect(again).toMatchObject({ firstOpen: false, installId: first.installId });
    const organic = await install({ ingestKey: key, platform: 'android', deviceId: 'appset-0002-bbbb', installReferrer: 'utm_source=google-play&utm_medium=organic' });
    expect(organic.matchType).toBe('organic');
    expect((await t.app.request('/sdk/v1/install', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ingestKey: 'orbp_wrong_key_123', platform: 'ios', deviceId: 'x'.repeat(10) }) })).status).toBe(401);

    const q = await t.req('POST', '/v1/metrics/query', { metrics: ['attributed_installs'], from: '2020-01-01', to: '2100-01-01', groupBy: ['source'] });
    const bySource = Object.fromEntries(q.json.data.map((r: any) => [r.source, r.metrics.attributed_installs]));
    expect(bySource).toEqual({ 'orbitry:tiktok_bio': 1, 'orbitry:organic': 1 });
    expect((await t.req('GET', '/v1/links')).json.data[0].clicks).toBe(2);

    const opened = await t.app.request('/sdk/v1/open', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ingestKey: key, slug: 'habits-tt', platform: 'ios' }) });
    expect(await opened.json()).toEqual({ deepLinkPath: '/paywall?offer=launch', source: 'tiktok_bio', campaign: 'launch' });

    const aasa = (await (await t.app.request('/.well-known/apple-app-site-association')).json()) as any;
    expect(aasa.applinks.details[0].appIDs).toEqual(['ABCDE12345.com.example.habits']);
    const assetlinks = (await (await t.app.request('/.well-known/assetlinks.json')).json()) as any;
    expect(assetlinks[0].target.sha256_cert_fingerprints[0]).toMatch(/^14:6D:E9/);
  });

  it('attributes iOS installs to Apple Ads campaigns via AdServices, retrying 404', async () => {
    let calls = 0;
    const f = (async (url: string, init?: RequestInit) => {
      if (String(url) !== 'https://api-adservices.apple.com/api/v1/') return new Response('?', { status: 500 });
      expect(new Headers(init?.headers).get('content-type')).toBe('text/plain');
      calls++;
      if (calls === 1) return new Response(null, { status: 404 });
      return Response.json({ attribution: true, orgId: 40669820, campaignId: 542370539, adGroupId: 542317095, countryOrRegion: 'US', conversionType: 'Download' });
    }) as typeof fetch;
    const { key } = await bootstrap(f);
    const res = await t.core.attribution.recordInstall({ ingestKey: key, platform: 'ios', deviceId: 'IDFV-0000-1111', appleAttributionToken: 'token-abc' });
    expect(res).toMatchObject({ matchType: 'apple_ads', source: 'apple_ads', campaign: '542370539' });
    expect(calls).toBe(2);
  }, 20_000);

  it('stores SKAN postbacks, always answers 200, counts verified winners once', async () => {
    const { appId } = await bootstrap();
    const post = (b: unknown) => t.app.request('/.well-known/skadnetwork/report-attribution/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
    expect((await post(APPLE_FINE)).status).toBe(200);
    expect((await post(APPLE_FINE)).status).toBe(200); // retry from the device: no double count
    expect((await post({ ...APPLE_COARSE, 'source-identifier': '40' })).status).toBe(200); // forged
    expect((await post('garbage')).status).toBe(200);
    const q = await t.req('POST', '/v1/metrics/query', { metrics: ['skan_installs'], from: '2020-01-01', to: '2100-01-01', appIds: [appId], groupBy: ['source', 'campaign'] });
    expect(q.json.data).toEqual([expect.objectContaining({ source: 'skan:com.example', campaignId: '5239', metrics: { skan_installs: 1 } })]);
  });
});
