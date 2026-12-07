import { afterEach, describe, expect, it } from 'vitest';
import { rcEvent, setup } from './helpers';

let t: Awaited<ReturnType<typeof setup>>;
afterEach(async () => t?.close());

async function rpc(key: string, method: string, params: unknown = {}, id = 1) {
  const res = await t.app.request('/mcp', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${key}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2025-06-18',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  });
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}

describe('MCP endpoint', () => {
  it('rejects requests without an API key', async () => {
    t = await setup();
    const res = await t.app.request('/mcp', { method: 'POST', body: '{}' });
    expect(res.status).toBe(401);
  });

  it('exposes only the tools the key is scoped for and answers queries', async () => {
    t = await setup();
    await t.req('POST', '/v1/auth/signup', { email: 'a@b.co', password: '12345678' });
    const app = await t.req('POST', '/v1/apps', { name: 'Habit Tracker' });
    const con = await t.req('POST', '/v1/connections', {
      provider: 'revenuecat',
      appId: app.json.id,
      credentials: { apiKey: 'sk_test_0123456789', projectId: 'p' },
      test: false,
    });
    await t.req('POST', `/webhooks/${con.json.id}`, rcEvent({ price: 49 }));

    const readKey = (await t.req('POST', '/v1/api-keys', { name: 'reader', scopes: ['apps:read', 'metrics:read'] })).json
      .key as string;

    const init = await rpc(readKey, 'initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'test', version: '1' },
    });
    expect(init.status).toBe(200);
    expect(init.json.result.serverInfo.name).toBe('orbitry');

    const tools = await rpc(readKey, 'tools/list', {}, 2);
    const names = tools.json.result.tools.map((x: any) => x.name).sort();
    expect(names).toEqual(['get_app_overview', 'list_apps', 'list_metrics', 'query_metrics', 'whoami']);

    const overview = await rpc(readKey, 'tools/call', { name: 'get_app_overview', arguments: { appId: app.json.id } }, 3);
    expect(overview.json.result.isError).toBeFalsy();
    const body = JSON.parse(overview.json.result.content[0].text);
    expect(body.current.revenue).toBe(49);

    const missing = await rpc(readKey, 'tools/call', { name: 'get_app_overview', arguments: { appId: 'app_nope' } }, 4);
    expect(missing.json.result.isError).toBe(true);
    expect(missing.json.result.content[0].text).toContain('not_found');
  });
});
