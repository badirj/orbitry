import { afterEach, describe, expect, it } from 'vitest';
import { setup } from './helpers';

let t: Awaited<ReturnType<typeof setup>>;
afterEach(async () => t?.close());

const rpc = (key: string, method: string, params: unknown = {}) =>
  t.app.request('/mcp', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-06-18' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });

describe('connected agents', () => {
  it('records the MCP client and counts its tool calls on the key', async () => {
    t = await setup();
    await t.req('POST', '/v1/auth/signup', { email: 'a@b.co', password: '12345678' });
    const { key, id } = (await t.req('POST', '/v1/api-keys', { name: 'Claude', scopes: ['apps:read'] })).json;

    let row = (await t.req('GET', '/v1/api-keys')).json.data.find((k: any) => k.id === id);
    expect(row.mcpLastAt).toBeNull();

    expect((await rpc(key, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-code', version: '2.1.0' } })).status).toBe(200);
    expect((await rpc(key, 'tools/call', { name: 'list_apps', arguments: {} })).status).toBe(200);
    await rpc(key, 'tools/call', { name: 'list_apps', arguments: {} });

    row = (await t.req('GET', '/v1/api-keys')).json.data.find((k: any) => k.id === id);
    expect(row.mcpClient).toBe('claude-code 2.1.0');
    expect(row.mcpCalls).toBe(2);
    expect(row.lastTool).toBe('list_apps');
    expect(row.mcpLastAt).not.toBeNull();
    expect(row.keyHash).toBeUndefined();
  });

  it('filters Home KPIs to one app', async () => {
    t = await setup();
    await t.req('POST', '/v1/auth/signup', { email: 'a@b.co', password: '12345678' });
    const a = (await t.req('POST', '/v1/apps', { name: 'A' })).json;
    const b = (await t.req('POST', '/v1/apps', { name: 'B' })).json;
    for (const app of [a, b]) {
      const con = (await t.req('POST', '/v1/connections', { provider: 'sandbox', appId: app.id, name: 'S', credentials: {}, config: { seed: app.name } })).json;
      await t.req('POST', `/v1/connections/${con.id}/sync`, {});
    }
    const all = (await t.req('GET', '/v1/home')).json;
    const one = (await t.req('GET', `/v1/home?appId=${a.id}`)).json;
    expect(one.kpis.revenue.total).toBeGreaterThan(0);
    expect(one.kpis.revenue.total).toBeLessThan(all.kpis.revenue.total);
    expect(one.apps).toHaveLength(2);
  });
});
