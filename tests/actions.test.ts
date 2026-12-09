import { afterEach, describe, expect, it } from 'vitest';
import { setup } from './helpers';

let t: Awaited<ReturnType<typeof setup>>;
afterEach(async () => t?.close());

/** Fake Graph API that records writes. */
function fakeGraph() {
  const writes: { path: string; body: Record<string, string> }[] = [];
  const notifications: string[] = [];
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
    if (path === 'act_123/insights') return Response.json({ data: [] });
    if (path === 'act_123/campaigns') {
      return Response.json({ data: [{ id: '111', name: 'US installs', effective_status: 'ACTIVE', daily_budget: '10000' }] });
    }
    return Response.json({ error: { code: 100, message: `unexpected ${path}` } }, { status: 400 });
  }) as typeof fetch;
  return { f, writes, notifications };
}

async function bootstrap() {
  const g = fakeGraph();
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
  const campaign = (await t.req('GET', `/v1/campaigns?appId=${app.json.id}`)).json.data[0];
  const key = (await t.req('POST', '/v1/api-keys', { name: 'agent', scopes: ['campaigns:read', 'campaigns:write'] })).json.key as string;
  const asAgent = (method: string, path: string, body?: unknown) => t.req(method, path, body, { authorization: `Bearer ${key}` });
  await t.req('PATCH', '/v1/settings', { notifyWebhookUrl: 'https://hooks.slack.test/T000/B000' });
  return { g, campaign, asAgent };
}

describe('approval queue', () => {
  it('runs an agent pause immediately and writes it to Meta', async () => {
    const { g, campaign, asAgent } = await bootstrap();
    const res = await asAgent('POST', '/v1/actions', { kind: 'campaign.pause', params: { campaignId: campaign.id }, reason: 'CPI doubled' });
    expect(res.status).toBe(201);
    expect(res.json.status).toBe('executed');
    expect(g.writes).toEqual([{ path: '111', body: { status: 'PAUSED' } }]);
    expect((await t.req('GET', '/v1/campaigns')).json.data[0].status).toBe('paused');
  });

  it('queues an agent budget increase until an owner approves it', async () => {
    const { g, campaign, asAgent } = await bootstrap();
    const dry = await asAgent('POST', '/v1/actions', {
      kind: 'campaign.set_budget',
      params: { campaignId: campaign.id, dailyBudgetUsd: 120 },
      dryRun: true,
    });
    expect(dry.json).toMatchObject({ dryRun: true, outcome: 'pending', diff: { dailyBudgetUsd: [100, 120] } });

    const req = await asAgent('POST', '/v1/actions', {
      kind: 'campaign.set_budget',
      params: { campaignId: campaign.id, dailyBudgetUsd: 120 },
      reason: 'ROAS 2.1 over 7 days',
    });
    expect(req.json.status).toBe('pending');
    expect(g.writes).toHaveLength(0);
    await new Promise((r) => setTimeout(r, 20));
    expect(g.notifications[0]).toContain('approval needed');

    // Agents cannot approve their own requests.
    expect((await asAgent('POST', `/v1/actions/${req.json.id}/approve`)).status).toBe(403);

    const approved = await t.req('POST', `/v1/actions/${req.json.id}/approve`, { note: 'ok' });
    expect(approved.json.status).toBe('executed');
    expect(g.writes).toEqual([{ path: '111', body: { daily_budget: '12000' } }]);
    expect((await t.req('GET', '/v1/campaigns')).json.data[0].dailyBudget).toBe(120);
    // Approving twice does nothing.
    expect((await t.req('POST', `/v1/actions/${req.json.id}/approve`)).status).toBe(409);
  });

  it('rejects changes beyond hard limits, for agents and owners alike', async () => {
    const { g, campaign, asAgent } = await bootstrap();
    const tooMuch = await asAgent('POST', '/v1/actions', { kind: 'campaign.set_budget', params: { campaignId: campaign.id, dailyBudgetUsd: 180 } });
    expect(tooMuch.json.status).toBe('rejected');
    expect(tooMuch.json.policyNotes[0]).toMatch(/80%/);
    const owner = await t.req('POST', '/v1/actions', { kind: 'campaign.set_budget', params: { campaignId: campaign.id, dailyBudgetUsd: 5000 } });
    expect(owner.json.status).toBe('rejected');
    expect(g.writes).toHaveLength(0);

    await t.req('PATCH', '/v1/settings', { guardrails: { maxIncreasePct: 100 } });
    const now = await asAgent('POST', '/v1/actions', { kind: 'campaign.set_budget', params: { campaignId: campaign.id, dailyBudgetUsd: 180 } });
    expect(now.json.status).toBe('pending');
  });

  it('re-checks guardrails at approval time', async () => {
    const { campaign, asAgent } = await bootstrap();
    const req = await asAgent('POST', '/v1/actions', { kind: 'campaign.set_budget', params: { campaignId: campaign.id, dailyBudgetUsd: 140 } });
    await t.req('PATCH', '/v1/settings', { guardrails: { maxDailyBudgetUsd: 120 } });
    const res = await t.req('POST', `/v1/actions/${req.json.id}/approve`);
    expect(res.status).toBe(409);
    expect((await t.req('GET', `/v1/actions/${req.json.id}`)).json.status).toBe('rejected');
  });

  it('lets the agent cancel and owners reject; members cannot decide', async () => {
    const { campaign, asAgent } = await bootstrap();
    const a = await asAgent('POST', '/v1/actions', { kind: 'campaign.resume', params: { campaignId: campaign.id } });
    expect(a.json.status).toBe('pending');
    expect((await asAgent('POST', `/v1/actions/${a.json.id}/cancel`)).json.status).toBe('canceled');

    const b = await asAgent('POST', '/v1/actions', { kind: 'campaign.resume', params: { campaignId: campaign.id } });
    const inv = await t.req('POST', '/v1/invites', { email: 'm@studio.dev', role: 'member' });
    const owner = (await t.req('GET', '/v1/members')).json.members[0];
    await t.req('POST', '/v1/auth/logout');
    await t.req('POST', '/v1/auth/accept-invite', { token: inv.json.token, password: 'member-pass' });
    expect((await t.req('POST', `/v1/actions/${b.json.id}/approve`)).status).toBe(403);
    expect((await t.req('POST', `/v1/actions/${b.json.id}/reject`)).status).toBe(403);
    expect(owner.role).toBe('owner');
  });

  it('expires stale pending requests', async () => {
    const { campaign, asAgent } = await bootstrap();
    await t.req('PATCH', '/v1/settings', { guardrails: { pendingTtlHours: 1 } });
    const a = await asAgent('POST', '/v1/actions', { kind: 'campaign.resume', params: { campaignId: campaign.id } });
    const { tables } = await import('@orbitry/db');
    const { eq } = await import('drizzle-orm');
    await t.core.ctx.db.update(tables.actionRequests).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(tables.actionRequests.id, a.json.id));
    expect(await t.core.actions.expirePending()).toBe(1);
    expect((await t.req('GET', `/v1/actions/${a.json.id}`)).json.status).toBe('expired');
  });
});
