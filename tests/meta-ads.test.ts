import { afterEach, describe, expect, it } from 'vitest';
import { rcEvent, setup } from './helpers';

let t: Awaited<ReturnType<typeof setup>>;
afterEach(async () => t?.close());

const TOKEN = 'EAAG-test-token-0123456789';

/** A tiny fake of the Graph API endpoints the connector uses. */
function fakeGraph(opts: { currency?: string } = {}) {
  const calls: URL[] = [];
  const headers: (string | null)[] = [];
  const fetchFn = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push(url);
    headers.push(new Headers(init?.headers).get('authorization'));
    const path = url.pathname.replace(/^\/v\d+\.\d+\//, '');
    const today = new Date().toISOString().slice(0, 10);

    if (path === 'act_123') return Response.json({ id: 'act_123', name: 'Studio', currency: opts.currency ?? 'USD', timezone_name: 'UTC' });
    if (path === 'act_123/insights') {
      if (url.searchParams.get('after') === 'page2') {
        return Response.json({
          data: [{ campaign_id: '222', date_start: today, country: 'DE', spend: '20', impressions: '2000', clicks: '40', actions: [{ action_type: 'mobile_app_install', value: '4' }] }],
        });
      }
      return Response.json({
        data: [{ campaign_id: '111', date_start: today, country: 'US', spend: '80', impressions: '10000', clicks: '300', actions: [{ action_type: 'mobile_app_install', value: '40' }] }],
        // Real paging links carry the token; the client must strip it.
        paging: { next: `https://graph.facebook.com/v26.0/act_123/insights?after=page2&access_token=${TOKEN}` },
      });
    }
    if (path === 'act_123/campaigns') {
      return Response.json({
        data: [
          { id: '111', name: 'US installs', effective_status: 'ACTIVE', objective: 'OUTCOME_APP_PROMOTION', daily_budget: '10000' },
          { id: '222', name: 'DE test', effective_status: 'PAUSED', objective: 'OUTCOME_APP_PROMOTION', daily_budget: '2500' },
        ],
      });
    }
    return Response.json({ error: { code: 100, message: `unexpected path ${path}` } }, { status: 400 });
  }) as typeof fetch;
  return { fetchFn, calls, headers };
}

async function connect(currency?: string, config: Record<string, unknown> = {}) {
  const g = fakeGraph({ currency });
  t = await setup({ fetch: g.fetchFn });
  await t.req('POST', '/v1/auth/signup', { email: 'a@b.co', password: '12345678' });
  const app = await t.req('POST', '/v1/apps', { name: 'Habit Tracker' });
  const con = await t.req('POST', '/v1/connections', {
    provider: 'meta-ads',
    appId: app.json.id,
    credentials: { accessToken: TOKEN, appSecret: 'app-secret-123' },
    config: { adAccountId: '123', ...config },
  });
  return { g, appId: app.json.id as string, con };
}

describe('Meta Ads connector', () => {
  it('refuses non-USD accounts without an FX rate when connecting', async () => {
    const { con } = await connect('TRY');
    expect(con.status).toBe(502);
    expect(con.json.error.message).toMatch(/fxRateToUsd/);
  });

  it('syncs spend, installs and campaigns, and never leaks the token into URLs', async () => {
    const { g, appId, con } = await connect();
    expect(con.status).toBe(201);
    expect(con.json.config.adAccountId).toBe('act_123');

    const run = await t.req('POST', `/v1/connections/${con.json.id}/sync`);
    expect(run.status).toBe(200);
    // First sync backfills 30 days.
    const days = (Date.parse(run.json.to) - Date.parse(run.json.from)) / 86_400_000 + 1;
    expect(days).toBe(30);

    for (const url of g.calls) {
      expect(url.searchParams.has('access_token')).toBe(false);
      expect(url.searchParams.get('appsecret_proof')).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(g.headers.every((h) => h === `Bearer ${TOKEN}`)).toBe(true);
    const insights = g.calls.find((u) => u.pathname.endsWith('/insights') && !u.searchParams.has('after'))!;
    expect(insights.searchParams.get('level')).toBe('campaign');
    expect(insights.searchParams.get('time_increment')).toBe('1');
    expect(insights.searchParams.get('breakdowns')).toBe('country');

    // Second sync only re-pulls the 7-day lookback.
    const again = await t.req('POST', `/v1/connections/${con.json.id}/sync`);
    expect((Date.parse(again.json.to) - Date.parse(again.json.from)) / 86_400_000 + 1).toBe(7);

    const campaigns = await t.req('GET', `/v1/campaigns?appId=${appId}`);
    expect(campaigns.json.data.map((c: any) => [c.name, c.status, c.dailyBudget, c.performance.spend, c.performance.installs])).toEqual([
      ['US installs', 'active', 100, 80, 40],
      ['DE test', 'paused', 25, 20, 4],
    ]);
    expect(campaigns.json.data[0].performance.cpi).toBe(2);

    // Revenue from RevenueCat + spend from Meta = ROAS.
    const rc = await t.req('POST', '/v1/connections', {
      provider: 'revenuecat',
      appId,
      credentials: { apiKey: 'sk_test_0123456789', projectId: 'p' },
      test: false,
    });
    await t.req('POST', `/webhooks/${rc.json.id}`, rcEvent({ price: 150 }));
    const overview = await t.req('GET', `/v1/apps/${appId}/overview`);
    expect(overview.json.current.spend).toBe(100);
    expect(overview.json.current.ad_installs).toBe(44);
    expect(overview.json.current.installs).toBeUndefined();
    expect(overview.json.derived.current.roas).toBe(1.5);
    expect(overview.json.derived.current.cac).toBe(100);
  });

  it('converts non-USD spend with the configured rate', async () => {
    const { appId, con } = await connect('TRY', { fxRateToUsd: 0.5 });
    expect(con.status).toBe(201);
    await t.req('POST', `/v1/connections/${con.json.id}/sync`);
    const overview = await t.req('GET', `/v1/apps/${appId}/overview`);
    expect(overview.json.current.spend).toBe(50);
  });

  it('serves campaigns to agents over MCP', async () => {
    const { con } = await connect();
    await t.req('POST', `/v1/connections/${con.json.id}/sync`);
    const key = (await t.req('POST', '/v1/api-keys', { name: 'agent', scopes: ['campaigns:read', 'metrics:read'] })).json.key;
    const res = await t.app.request('/mcp', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${key}`,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_campaigns', arguments: { status: ['active'] } } }),
    });
    const body = JSON.parse(((await res.json()) as any).result.content[0].text);
    expect(body.data.map((c: any) => c.name)).toEqual(['US installs']);
  });
});
