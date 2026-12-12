import { afterEach, describe, expect, it } from 'vitest';
import { setup } from './helpers';

let t: Awaited<ReturnType<typeof setup>>;
afterEach(async () => t?.close());

describe('connector catalogue', () => {
  it('ships every connector with a usable form schema', async () => {
    t = await setup();
    await t.req('POST', '/v1/auth/signup', { email: 'a@b.co', password: '12345678' });
    const res = await t.req('GET', '/v1/connectors');
    expect(res.json.data.map((c: any) => c.id).sort()).toEqual(
      ['app-store-connect', 'apple-ads', 'appsflyer', 'google-ads', 'google-play', 'meta-ads', 'revenuecat', 'tiktok-ads', 'youtube', 'instagram', 'tiktok-content', 'postiz', 'adjust', 'posthog', 'amplitude', 'ga4', 'sandbox', 'meta-ad-library', 'tiktok-ad-library', 'applovin-max', 'applovin-ads', 'admob', 'unity-ads', 'snapchat-ads', 'adapty', 'mixpanel', 'stripe', 'hardal', 'custom'].sort(),
    );
    for (const c of res.json.data) {
      expect(c.credentialsSchema.type).toBe('object');
      // The sandbox needs no credentials on purpose; every real platform does.
      if (c.id !== 'sandbox') expect(Object.keys(c.credentialsSchema.properties ?? {}).length).toBeGreaterThan(0);
      expect(c.supportsSync || c.supportsWebhooks || c.supportsPublishing || c.supportsAdLibrary).toBe(true);
    }
    const byId = Object.fromEntries(res.json.data.map((c: any) => [c.id, c]));
    expect(byId['meta-ads'].campaignActions).toEqual(['createCampaign', 'listAds', 'setAdStatus', 'setStatus', 'setDailyBudget']);
    expect(byId['meta-ads'].campaignCreateOptions.required).toEqual(['pageId', 'applicationId']);
    expect(byId['google-play'].supportsReviewReplies).toBe(true);
    expect(byId.instagram.publishMedia).toEqual(['video', 'image']);
    {
    }
  });

});
