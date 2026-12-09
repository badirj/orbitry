import { afterEach, describe, expect, it } from 'vitest';
import { matches } from '../packages/core/src/services/rules';
import { setup } from './helpers';

let t: Awaited<ReturnType<typeof setup>>;
afterEach(async () => t?.close());

function fakeMeta() {
  const writes: { path: string; body: Record<string, string> }[] = [];
  const notifications: string[] = [];
  const today = new Date().toISOString().slice(0, 10);
  const f = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.hostname === 'hooks.slack.test') {
      notifications.push(JSON.parse(String(init?.body)).text);
      return new Response('ok');
    }
    const path = url.pathname.replace(/^\/v\d+\.\d+\//, '');
    if (init?.method === 'POST') {
      writes.push({ path, body: Object.fromEntries(new URLSearchParams(String(init.body))) });
      return Response.json({ success: true });
    }
    if (path === 'act_123') return Response.json({ id: 'act_123', currency: 'USD' });
    if (path === 'act_123/insights') {
      return Response.json({
        data: [
          // Expensive: $90 for 10 installs = $9 CPI
          { campaign_id: '111', date_start: today, country: 'US', spend: '90', impressions: '9000', clicks: '90', actions: [{ action_type: 'mobile_app_install', value: '10' }] },
          // Cheap: $40 for 20 installs = $2 CPI
          { campaign_id: '222', date_start: today, country: 'US', spend: '40', impressions: '9000', clicks: '90', actions: [{ action_type: 'mobile_app_install', value: '20' }] },
          // Spending with no installs, but under the minimum spend
          { campaign_id: '333', date_start: today, country: 'US', spend: '5', impressions: '100', clicks: '1' },
        ],
      });
    }
    if (path === 'act_123/campaigns') {
      return Response.json({
        data: [
          { id: '111', name: 'Expensive', effective_status: 'ACTIVE', daily_budget: '10000' },
          { id: '222', name: 'Cheap', effective_status: 'ACTIVE', daily_budget: '5000' },
          { id: '333', name: 'Tiny', effective_status: 'ACTIVE', daily_budget: '500' },
        ],
      });
    }
    return Response.json({ error: { code: 100, message: `unexpected ${path}` } }, { status: 400 });
  }) as typeof fetch;
  return { f, writes, notifications };
}

async function bootstrap() {
  const g = fakeMeta();
  t = await setup({ fetch: g.f });
  await t.req('POST', '/v1/auth/signup', { email: 'owner@studio.dev', password: '12345678' });
  const app = await t.req('POST', '/v1/apps', { name: 'Habits' });
  const con = await t.req('POST', '/v1/connections', {
    provider: 'meta-ads',
    appId: app.json.id,
    credentials: { accessToken: 'EAAG-test-token-0123456789' },
    config: { adAccountId: '123' },
  });
  await t.req('POST', `/v1/connections/${con.json.id}/sync`);
  await t.req('PATCH', '/v1/settings', { notifyWebhookUrl: 'https://hooks.slack.test/T/B' });
  return { g, appId: app.json.id as string };
}

describe('rule conditions', () => {
  const perf = { spend: 50, impressions: 1000, clicks: 10, installs: 0, cpi: null, ctr: 0.01, cpm: 50 };
  it('treats spend without installs as infinite CPI and respects min spend', () => {
    expect(matches({ metric: 'cpi', op: 'gt', value: 5, windowDays: 3, minSpendUsd: 0 }, perf)).toBe(true);
    expect(matches({ metric: 'cpi', op: 'gt', value: 5, windowDays: 3, minSpendUsd: 60 }, perf)).toBe(false);
    expect(matches({ metric: 'cpi', op: 'lt', value: 5, windowDays: 3, minSpendUsd: 0 }, perf)).toBe(false);
  });
});

describe('rules engine', () => {
  it('pauses only campaigns over the CPI threshold, once per cooldown', async () => {
    const { g, appId } = await bootstrap();
    const rule = await t.req('POST', '/v1/rules', {
      name: 'CPI guard',
      appId,
      condition: { metric: 'cpi', op: 'gt', value: 5, windowDays: 3, minSpendUsd: 20 },
      action: { type: 'pause' },
    });
    expect(rule.status).toBe(201);

    const preview = await t.req('GET', `/v1/rules/${rule.json.id}/preview`);
    expect(preview.json.results.map((r: any) => [r.name, r.outcome])).toEqual([['Expensive', 'would_trigger']]);
    expect(g.writes).toHaveLength(0);

    const [run] = await t.core.rules.runDue(60);
    expect(run!.results).toMatchObject([{ name: 'Expensive', outcome: 'executed' }]);
    expect(g.writes).toEqual([{ path: '111', body: { status: 'PAUSED' } }]);

    // Not due again within the hour; and even when forced, the paused campaign is no longer active.
    expect(await t.core.rules.runDue(60)).toHaveLength(0);
    const actions = (await t.req('GET', '/v1/actions')).json.data;
    expect(actions[0]).toMatchObject({ kind: 'campaign.pause', requestedByType: 'system', status: 'executed' });
    expect(actions[0].reason).toContain('CPI guard');
  });

  it('queues rule budget increases for approval and notifies', async () => {
    const { g, appId } = await bootstrap();
    await t.req('POST', '/v1/rules', {
      name: 'Scale winners',
      appId,
      condition: { metric: 'cpi', op: 'lt', value: 3, windowDays: 3, minSpendUsd: 20 },
      action: { type: 'change_budget', pct: 20 },
    });
    const [run] = await t.core.rules.runDue(60);
    expect(run!.results).toMatchObject([{ name: 'Cheap', outcome: 'pending' }]);
    expect(g.writes).toHaveLength(0);
    const pending = (await t.req('GET', '/v1/actions?status=pending')).json.data;
    expect(pending[0].diff).toEqual({ dailyBudgetUsd: [50, 60] });
    await new Promise((r) => setTimeout(r, 20));
    expect(g.notifications.some((n) => n.includes('approval needed'))).toBe(true);
  });

  it('requires campaigns:write to create rules', async () => {
    await bootstrap();
    const key = (await t.req('POST', '/v1/api-keys', { name: 'ro', scopes: ['campaigns:read'] })).json.key;
    const res = await t.req('POST', '/v1/rules', { name: 'x', condition: { metric: 'spend', op: 'gt', value: 1 }, action: { type: 'notify' } }, { authorization: `Bearer ${key}` });
    expect(res.status).toBe(403);
  });
});
