import { serve } from '@hono/node-server';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { isPrivateHost } from '../packages/core/src/services/settings';
import { setup } from './helpers';

let t: Awaited<ReturnType<typeof setup>>;
afterEach(async () => t?.close());

function fakeGraph() {
  const writes: { path: string; body: Record<string, string> }[] = [];
  const f = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const path = url.pathname.replace(/^\/v\d+\.\d+\//, '');
    if (init?.method === 'POST') {
      writes.push({ path, body: Object.fromEntries(new URLSearchParams(String(init.body))) });
      await new Promise((r) => setTimeout(r, 30));
      return Response.json({ success: true });
    }
    if (path === 'act_123') return Response.json({ id: 'act_123', currency: 'USD' });
    if (path === 'act_123/insights') return Response.json({ data: [] });
    if (path === 'act_123/campaigns') return Response.json({ data: [{ id: '111', name: 'US', effective_status: 'ACTIVE', daily_budget: '10000' }] });
    return Response.json({ error: { message: 'unexpected' } }, { status: 400 });
  }) as typeof fetch;
  return { f, writes };
}

async function bootstrap() {
  const g = fakeGraph();
  t = await setup({ fetch: g.f });
  await t.req('POST', '/v1/auth/signup', { email: 'owner@studio.dev', password: '12345678' });
  const app = await t.req('POST', '/v1/apps', { name: 'Habits' });
  const other = await t.req('POST', '/v1/apps', { name: 'Other' });
  const con = await t.req('POST', '/v1/connections', { provider: 'meta-ads', appId: app.json.id, credentials: { accessToken: 'EAAG-test-token-0123456789' }, config: { adAccountId: '123' } });
  await t.req('POST', `/v1/connections/${con.json.id}/sync`);
  const campaign = (await t.req('GET', '/v1/campaigns')).json.data[0];
  return { g, campaign, appId: app.json.id as string, otherAppId: other.json.id as string };
}

describe('QA phase 2: approvals under pressure', () => {
  it('runs a request once when two admins approve at the same time', async () => {
    const { g, campaign } = await bootstrap();
    const key = (await t.req('POST', '/v1/api-keys', { name: 'a', scopes: ['campaigns:read', 'campaigns:write'] })).json.key;
    const req = await t.req('POST', '/v1/actions', { kind: 'campaign.set_budget', params: { campaignId: campaign.id, dailyBudgetUsd: 110 } }, { authorization: `Bearer ${key}` });
    const [a, b] = await Promise.all([t.req('POST', `/v1/actions/${req.json.id}/approve`), t.req('POST', `/v1/actions/${req.json.id}/approve`)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(g.writes).toHaveLength(1);
  });

  it('keeps app-restricted keys away from other apps\' campaigns', async () => {
    const { g, campaign, otherAppId } = await bootstrap();
    const key = (await t.req('POST', '/v1/api-keys', { name: 'scoped', scopes: ['campaigns:read', 'campaigns:write'], appIds: [otherAppId] })).json.key;
    const res = await t.req('POST', '/v1/actions', { kind: 'campaign.pause', params: { campaignId: campaign.id } }, { authorization: `Bearer ${key}` });
    expect(res.status).toBe(404);
    expect(g.writes).toHaveLength(0);
    expect((await t.req('GET', '/v1/actions', undefined, { authorization: `Bearer ${key}` })).json.data).toHaveLength(0);
  });
});

describe('QA phase 2: settings', () => {
  it('rejects internal notification targets and member edits', async () => {
    await bootstrap();
    for (const url of ['https://127.0.0.1/x', 'https://169.254.169.254/latest', 'https://localhost/x', 'https://[::1]/x', 'http://hooks.slack.com/x']) {
      expect((await t.req('PATCH', '/v1/settings', { notifyWebhookUrl: url })).status).toBe(400);
    }
    expect((await t.req('PATCH', '/v1/settings', { notifyWebhookUrl: 'https://hooks.slack.com/services/T/B/x' })).status).toBe(200);
    expect(isPrivateHost('10.1.2.3')).toBe(true);
    expect(isPrivateHost('hooks.slack.com')).toBe(false);
    expect((await t.req('PATCH', '/v1/settings', { guardrails: { maxIncreasePct: -5 } })).status).toBe(400);

    const inv = await t.req('POST', '/v1/invites', { email: 'm@studio.dev', role: 'member' });
    await t.req('POST', '/v1/auth/logout');
    await t.req('POST', '/v1/auth/accept-invite', { token: inv.json.token, password: 'member-pass' });
    expect((await t.req('PATCH', '/v1/settings', { guardrails: { maxDailyBudgetUsd: 99999 } })).status).toBe(403);
    expect((await t.req('GET', '/v1/settings')).json.notifyWebhookConfigured).toBe(true);
  });
});

describe('QA phase 2: MCP write tools over HTTP', () => {
  it('exposes write tools only with write scopes and returns guardrail decisions', async () => {
    const { campaign } = await bootstrap();
    const key = (await t.req('POST', '/v1/api-keys', { name: 'agent', scopes: ['campaigns:read', 'campaigns:write', 'reviews:read', 'content:read'] })).json.key;
    const server = serve({ fetch: t.app.fetch, port: 0 });
    await new Promise((r) => server.once('listening', r));
    const port = (server.address() as AddressInfo).port;
    const client = new Client({ name: 'qa', version: '1.0.0' });
    try {
      await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${key}` } } }));
      const names = (await client.listTools()).tools.map((x) => x.name);
      expect(names).toEqual(expect.arrayContaining(['pause_campaign', 'set_campaign_budget', 'create_rule', 'list_action_requests', 'list_reviews', 'list_posts']));
      expect(names).not.toContain('reply_to_review');
      expect(names).not.toContain('publish_post');
      const res = await client.callTool({
        name: 'set_campaign_budget',
        arguments: { campaignId: campaign.id, dailyBudgetUsd: 200, reason: 'test the cap', dryRun: true },
      });
      const out = JSON.parse((res.content as { text: string }[])[0]!.text);
      expect(out).toMatchObject({ dryRun: true, outcome: 'reject' });
    } finally {
      await client.close();
      server.close();
    }
  });
});
