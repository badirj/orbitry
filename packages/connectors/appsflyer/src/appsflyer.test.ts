import { silentLogger } from '@orbitry/connector-sdk';
import { describe, expect, it } from 'vitest';
import { appsflyer, mapPartnersByDate } from './index';

const csv = [
  'Date,Agency/PMD (af_prt),Media Source (pid),Campaign (c),Impressions,Clicks,CTR,Installs,Conversion Rate',
  '2026-12-01,None,Facebook Ads,US Installs,1000,50,0.05,20,0.4',
  '2026-12-01,AgencyX,Facebook Ads,US Installs,0,0,0,5,0',
  '2026-12-01,None,googleadwords_int,UAC iOS,0,0,0,7,0',
  '2026-12-01,None,Organic,None,0,0,0,100,0',
].join('\n');

describe('appsflyer', () => {
  it('stores attributed installs per media source and campaign', () => {
    const points = mapPartnersByDate(csv, 'ios');
    expect(points.map((p) => [p.source, p.campaignId, p.value])).toEqual([
      ['appsflyer:facebook_ads', 'US Installs', 25],
      ['appsflyer:googleadwords_int', 'UAC iOS', 7],
      ['appsflyer:organic', '', 100],
    ]);
    expect(points.every((p) => p.metric === 'attributed_installs' && p.platform === 'ios')).toBe(true);
  });

  it('calls the aggregate Pull API with a bearer token', async () => {
    const urls: URL[] = [];
    const f = (async (u: URL, init?: RequestInit) => {
      urls.push(new URL(String(u)));
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer af-token-0123456789abcdef');
      return new Response(csv);
    }) as unknown as typeof fetch;
    const config = appsflyer.configSchema.parse({ appId: 'com.example.habits' });
    const res = await appsflyer.sync!({ credentials: { apiToken: 'af-token-0123456789abcdef' }, config, range: { from: '2026-11-01', to: '2026-12-15' }, fetch: f, logger: silentLogger });
    expect(urls.map((u) => [u.pathname, u.searchParams.get('from'), u.searchParams.get('to')])).toEqual([
      ['/api/agg-data/export/app/com.example.habits/partners_by_date_report/v5', '2026-11-01', '2026-11-30'],
      ['/api/agg-data/export/app/com.example.habits/partners_by_date_report/v5', '2026-12-01', '2026-12-15'],
    ]);
    expect(res.metrics[0]?.platform).toBe('android');
  });
});
