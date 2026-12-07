import { describe, expect, it } from 'vitest';
import { graphErrorMessage } from './graph';
import { mapCampaign, mapInsights, usdRate } from './index';

const config = {
  adAccountId: 'act_1',
  apiVersion: 'v26.0',
  breakdownByCountry: true,
  installActionTypes: ['mobile_app_install'],
};

describe('mapInsights', () => {
  it('converts spend to USD and counts install actions', () => {
    const points = mapInsights(
      [
        {
          campaign_id: '42',
          date_start: '2026-12-01',
          country: 'tr',
          spend: '1000.00',
          impressions: '50000',
          clicks: '900',
          actions: [
            { action_type: 'mobile_app_install', value: '120' },
            { action_type: 'link_click', value: '800' },
          ],
        },
      ],
      0.03,
      ['mobile_app_install'],
    );
    const byMetric = Object.fromEntries(points.map((p) => [p.metric, p]));
    expect(byMetric.spend).toMatchObject({ value: 30, country: 'TR', campaignId: '42', mode: 'set', source: 'meta-ads' });
    expect(byMetric.ad_installs?.value).toBe(120);
    expect(byMetric.impressions?.value).toBe(50000);
    expect(byMetric.clicks?.value).toBe(900);
  });

  it('uses ZZ for unknown countries and zero for missing actions', () => {
    const points = mapInsights([{ campaign_id: '1', date_start: '2026-12-01', country: 'unknown', spend: '5' }], 1, [
      'mobile_app_install',
    ]);
    expect(points.find((p) => p.metric === 'ad_installs')).toMatchObject({ value: 0, country: 'ZZ' });
  });
});

describe('mapCampaign', () => {
  it('normalizes status and converts minor-unit budgets', () => {
    expect(
      mapCampaign({ id: '1', name: 'A', effective_status: 'CAMPAIGN_PAUSED', daily_budget: '5000' }, 1),
    ).toMatchObject({ status: 'paused', dailyBudget: 50, lifetimeBudget: null });
    expect(mapCampaign({ id: '2', name: 'B', effective_status: 'ACTIVE', daily_budget: '0' }, 1)).toMatchObject({
      status: 'active',
      dailyBudget: null,
    });
  });
});

describe('usdRate', () => {
  it('requires a rate for non-USD accounts', () => {
    expect(usdRate({ id: 'act_1', currency: 'USD' }, config)).toBe(1);
    expect(() => usdRate({ id: 'act_1', currency: 'TRY' }, config)).toThrow(/fxRateToUsd/);
    expect(usdRate({ id: 'act_1', currency: 'TRY' }, { ...config, fxRateToUsd: 0.029 })).toBe(0.029);
  });
});

describe('graphErrorMessage', () => {
  it('explains common failures', () => {
    expect(graphErrorMessage(400, { error: { code: 190, message: 'x' } })).toMatch(/expired/);
    expect(graphErrorMessage(400, { error: { code: 17, message: 'x' } })).toMatch(/rate limit/);
    expect(graphErrorMessage(403, { error: { code: 200, message: 'no' } })).toMatch(/ads_read/);
  });
});
