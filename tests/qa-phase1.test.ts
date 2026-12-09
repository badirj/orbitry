import { serve } from '@hono/node-server';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { rcEvent, setup } from './helpers';

let t: Awaited<ReturnType<typeof setup>>;
afterEach(async () => t?.close());

async function owner(fetchFn?: typeof fetch) {
  t = await setup({ fetch: fetchFn });
  await t.req('POST', '/v1/auth/signup', { email: 'owner@studio.dev', password: '12345678' });
  const app = await t.req('POST', '/v1/apps', { name: 'Habit Tracker' });
  return app.json.id as string;
}

describe('QA phase 1: request hardening', () => {
  it('rejects cookie-authenticated writes without the client header (CSRF guard)', async () => {
    await owner();
    const res = await t.req('POST', '/v1/apps', { name: 'x' }, { 'x-orbitry-client': '' });
    expect(res.status).toBe(403);
    // GETs and API-key requests are unaffected.
    expect((await t.req('GET', '/v1/apps', undefined, { 'x-orbitry-client': '' })).status).toBe(200);
    const key = (await t.req('POST', '/v1/api-keys', { name: 'k', scopes: ['apps:write', 'apps:read'] })).json.key;
    const viaKey = await t.app.request('/v1/apps', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'from agent' }),
    });
    expect(viaKey.status).toBe(201);
  });

  it('limits body size and login attempts, and sets security headers', async () => {
    await owner();
    const big = await t.req('POST', '/v1/apps', { name: 'x'.repeat(1_100_000) });
    expect(big.status).toBe(413);

    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      statuses.push((await t.req('POST', '/v1/auth/login', { email: 'owner@studio.dev', password: 'wrong-password' })).status);
    }
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses.at(-1)).toBe(429);

    const res = await t.app.request('/health');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN');
  });
});

describe('QA phase 1: connection lifecycle', () => {
  it('rotates credentials without exposing them, and pausing stops webhooks', async () => {
    const seen: string[] = [];
    const appId = await owner((async (_url: string, init?: RequestInit) => {
      seen.push(new Headers(init?.headers).get('authorization') ?? '');
      return Response.json({ metrics: [] });
    }) as typeof fetch);
    const con = await t.req('POST', '/v1/connections', {
      provider: 'revenuecat',
      appId,
      credentials: { apiKey: 'sk_old_0123456789', projectId: 'p', webhookSecret: 'whsec_0123456789abcdef' },
    });
    expect(con.status).toBe(201);

    const patched = await t.req('PATCH', `/v1/connections/${con.json.id}`, { name: 'RC prod', credentials: { apiKey: 'sk_new_0123456789' } });
    expect(patched.status).toBe(200);
    expect(patched.json.name).toBe('RC prod');
    expect(JSON.stringify(patched.json)).not.toContain('sk_new');
    expect(seen.at(-1)).toBe('Bearer sk_new_0123456789');

    // The webhook secret survived the partial update.
    const hook = (secret: string) =>
      t.req('POST', `/webhooks/${con.json.id}`, rcEvent({}), { authorization: `Bearer ${secret}` });
    expect((await hook('whsec_0123456789abcdef')).status).toBe(200);

    await t.req('PATCH', `/v1/connections/${con.json.id}`, { status: 'paused' });
    expect((await hook('whsec_0123456789abcdef')).status).toBe(404);
    const audit = await t.req('GET', '/v1/audit-log');
    const rotated = audit.json.data.find((e: any) => e.action === 'connection.updated' && e.data.credentialsRotated);
    expect(rotated).toBeTruthy();
    expect(JSON.stringify(audit.json)).not.toContain('sk_new');
  });
});

describe('QA phase 1: team invites', () => {
  it('invites a read-only member who can sign in but not write', async () => {
    await owner();
    const inv = await t.req('POST', '/v1/invites', { email: 'Analyst@Studio.dev', role: 'member' });
    expect(inv.status).toBe(201);
    const token = inv.json.token as string;
    expect((await t.req('GET', '/v1/members')).json.invites).toHaveLength(1);

    await t.req('POST', '/v1/auth/logout');
    const accepted = await t.req('POST', '/v1/auth/accept-invite', { token, password: 'analyst-pass', name: 'Ana' });
    expect(accepted.status).toBe(200);
    const me = await t.req('GET', '/v1/me');
    expect(me.json.user.email).toBe('analyst@studio.dev');
    expect(me.json.canWrite).toBe(false);
    expect((await t.req('GET', '/v1/apps')).json.data).toHaveLength(1);
    expect((await t.req('POST', '/v1/apps', { name: 'nope' })).status).toBe(403);
    expect((await t.req('POST', '/v1/invites', { email: 'x@y.co' })).status).toBe(403);
    // Invite tokens are single use.
    expect((await t.req('POST', '/v1/auth/accept-invite', { token, password: 'analyst-pass' })).status).toBe(400);
  });
});

describe('QA phase 1: real MCP client over HTTP', () => {
  it('connects with the official SDK client, lists tools and calls one', async () => {
    const appId = await owner();
    const con = await t.req('POST', '/v1/connections', {
      provider: 'revenuecat',
      appId,
      credentials: { apiKey: 'sk_test_0123456789', projectId: 'p' },
      test: false,
    });
    await t.req('POST', `/webhooks/${con.json.id}`, rcEvent({ price: 19.99 }));
    const key = (await t.req('POST', '/v1/api-keys', { name: 'claude', scopes: ['apps:read', 'metrics:read', 'campaigns:read'] })).json.key;

    const server = serve({ fetch: t.app.fetch, port: 0 });
    await new Promise((r) => server.once('listening', r));
    const port = (server.address() as AddressInfo).port;
    const client = new Client({ name: 'qa', version: '1.0.0' });
    try {
      await client.connect(
        new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), {
          requestInit: { headers: { Authorization: `Bearer ${key}` } },
        }),
      );
      const { tools } = await client.listTools();
      expect(tools.map((x) => x.name)).toContain('list_campaigns');
      expect(tools.map((x) => x.name)).not.toContain('sync_connection');
      const result = await client.callTool({ name: 'get_app_overview', arguments: { appId } });
      const text = (result.content as { type: string; text: string }[])[0]!.text;
      expect(JSON.parse(text).current.revenue).toBe(19.99);
    } finally {
      await client.close();
      server.close();
    }
  });
});
