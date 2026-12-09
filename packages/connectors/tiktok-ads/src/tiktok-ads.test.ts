import { silentLogger } from '@orbitry/connector-sdk';
import { describe, expect, it } from 'vitest';
import { mapCampaign, tiktokAds } from './index';

function fake(currency = 'USD', code = 0) {
  const urls: URL[] = [];
  const f = (async (input: URL, init?: RequestInit) => {
    const url = new URL(String(input));
    urls.push(url);
    expect(new Headers(init?.headers).get('access-token')).toBe('tt-token-123');
    if (code) return Response.json({ code, message: 'Access token is incorrect', request_id: 'r1' });
    if (url.pathname.endsWith('/advertiser/info/')) return Response.json({ code: 0, data: { list: [{ currency }] } });
    if (url.pathname.endsWith('/report/integrated/get/')) {
      const page = Number(url.searchParams.get('page'));
      return Response.json({
        code: 0,
        data: {
          list: [{ dimensions: { campaign_id: '17', stat_time_day: `2026-12-0${page} 00:00:00` }, metrics: { spend: '30.50', impressions: '4000', clicks: '80', app_install: '25' } }],
          page_info: { page, total_page: 2 },
        },
      });
    }
    return Response.json({
      code: 0,
      data: { list: [{ campaign_id: '17', campaign_name: 'TT iOS', operation_status: 'ENABLE', budget: 40, budget_mode: 'BUDGET_MODE_DAY', objective_type: 'APP_PROMOTION' }], page_info: { total_page: 1 } },
    });
  }) as unknown as typeof fetch;
  return { f, urls };
}

const credentials = { accessToken: 'tt-token-123' };

describe('tiktok-ads', () => {
  it('pages through the daily campaign report and maps campaigns', async () => {
    const { f, urls } = fake();
    const config = tiktokAds.configSchema.parse({ advertiserId: '700' });
    const res = await tiktokAds.sync!({ credentials, config, range: { from: '2026-12-01', to: '2026-12-02' }, fetch: f, logger: silentLogger });
    const spend = res.metrics.filter((m) => m.metric === 'spend');
    expect(spend.map((m) => [m.date, m.value])).toEqual([
      ['2026-12-01', 30.5],
      ['2026-12-02', 30.5],
    ]);
    expect(res.metrics.find((m) => m.metric === 'ad_installs')?.value).toBe(25);
    expect(res.campaigns).toEqual([expect.objectContaining({ name: 'TT iOS', status: 'active', dailyBudget: 40, lifetimeBudget: null })]);
    const report = urls.find((u) => u.pathname.endsWith('/report/integrated/get/'))!;
    expect(JSON.parse(report.searchParams.get('dimensions')!)).toEqual(['campaign_id', 'stat_time_day']);
    expect(report.searchParams.get('data_level')).toBe('AUCTION_CAMPAIGN');
  });

  it('surfaces API error codes with a hint', async () => {
    const { f } = fake('USD', 40105);
    const config = tiktokAds.configSchema.parse({ advertiserId: '700' });
    await expect(tiktokAds.testConnection!({ credentials, config, fetch: f, logger: silentLogger })).rejects.toThrow(/40105.*invalid or expired/);
  });

  it('maps lifetime budgets and paused campaigns', () => {
    expect(mapCampaign({ campaign_id: '1', campaign_name: 'x', operation_status: 'DISABLE', budget: '500', budget_mode: 'BUDGET_MODE_TOTAL' }, 1)).toMatchObject({
      status: 'paused',
      dailyBudget: null,
      lifetimeBudget: 500,
    });
  });
});

describe('tiktok-ads actions', () => {
  it('posts status and budget updates', async () => {
    const posts: { path: string; body: any }[] = [];
    const f = (async (input: URL | string, init?: RequestInit) => {
      const url = new URL(String(input));
      if (init?.method === 'POST') {
        posts.push({ path: url.pathname, body: JSON.parse(String(init.body)) });
        return Response.json({ code: 0, data: {} });
      }
      return Response.json({ code: 0, data: { list: [{ currency: 'USD' }] } });
    }) as unknown as typeof fetch;
    const config = tiktokAds.configSchema.parse({ advertiserId: '700' });
    const ctx = { credentials, config, fetch: f, logger: silentLogger };
    await tiktokAds.campaignActions!.setStatus!(ctx, { campaignId: '17', status: 'active' });
    await tiktokAds.campaignActions!.setDailyBudget!(ctx, { campaignId: '17', dailyBudgetUsd: 55.5 });
    expect(posts).toEqual([
      { path: '/open_api/v1.3/campaign/status/update/', body: { advertiser_id: '700', campaign_ids: ['17'], operation_status: 'ENABLE' } },
      { path: '/open_api/v1.3/campaign/update/', body: { advertiser_id: '700', campaign_id: '17', budget: 55.5 } },
    ]);
  });
});
