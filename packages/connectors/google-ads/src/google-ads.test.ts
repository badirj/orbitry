import { silentLogger } from '@orbitry/connector-sdk';
import { describe, expect, it } from 'vitest';
import { googleAds } from './index';

function fake(currency = 'USD') {
  const queries: string[] = [];
  const headers: Headers[] = [];
  const f = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === 'https://oauth2.googleapis.com/token') {
      const body = new URLSearchParams(String(init?.body));
      expect(body.get('grant_type')).toBe('refresh_token');
      return Response.json({ access_token: 'ya29.token' });
    }
    expect(url).toBe('https://googleads.googleapis.com/v26/customers/1234567890/googleAds:searchStream');
    headers.push(new Headers(init?.headers));
    const q = JSON.parse(String(init?.body)).query as string;
    queries.push(q);
    if (q.includes('FROM customer')) return Response.json([{ results: [{ customer: { currencyCode: currency } }] }]);
    if (q.includes('conversion_action_category IN')) {
      return Response.json([
        {
          results: [
            { segments: { date: '2026-12-01', conversionActionCategory: 'DOWNLOAD' }, campaign: { id: '9' }, metrics: { conversions: 12.0 } },
          ],
        },
      ]);
    }
    if (q.includes('metrics.cost_micros')) {
      return Response.json([
        {
          results: [
            { segments: { date: '2026-12-01' }, campaign: { id: '9' }, metrics: { costMicros: '45500000', impressions: '1000', clicks: '50' } },
            { segments: { date: '2026-12-02' }, campaign: { id: '9' }, metrics: { costMicros: '10000000', impressions: '200', clicks: '5' } },
          ],
        },
      ]);
    }
    return Response.json([
      { results: [{ campaign: { id: '9', name: 'UAC iOS', status: 'ENABLED', advertisingChannelType: 'MULTI_CHANNEL' }, campaignBudget: { amountMicros: '20000000' } }] },
    ]);
  }) as typeof fetch;
  return { f, queries, headers };
}

const credentials = { clientId: 'client-id-123', clientSecret: 'secret', refreshToken: '1//refresh-token' };

describe('google-ads', () => {
  it('maps cost, installs and campaigns', async () => {
    const { f, queries, headers } = fake();
    const config = googleAds.configSchema.parse({ customerId: '123-456-7890', loginCustomerId: '111-222-3333' });
    const res = await googleAds.sync!({
      credentials,
      config,
      range: { from: '2026-12-01', to: '2026-12-02' },
      fetch: f,
      logger: silentLogger,
    });
    const pick = (metric: string, date: string) => res.metrics.find((m) => m.metric === metric && m.date === date)?.value;
    expect(pick('spend', '2026-12-01')).toBe(45.5);
    expect(pick('ad_installs', '2026-12-01')).toBe(12);
    expect(pick('ad_installs', '2026-12-02')).toBe(0);
    expect(res.campaigns).toEqual([
      expect.objectContaining({ externalId: '9', name: 'UAC iOS', status: 'active', dailyBudget: 20 }),
    ]);
    expect(queries.some((q) => q.includes("BETWEEN '2026-12-01' AND '2026-12-02'"))).toBe(true);
    expect(headers[0]!.get('login-customer-id')).toBe('1112223333');
    expect(headers[0]!.has('developer-token')).toBe(false);
  });

  it('requires an FX rate for non-USD accounts', async () => {
    const { f } = fake('EUR');
    const config = googleAds.configSchema.parse({ customerId: '1234567890' });
    await expect(googleAds.testConnection!({ credentials, config, fetch: f, logger: silentLogger })).rejects.toThrow(/fxRateToUsd/);
  });
});
