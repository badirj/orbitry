import type { AddressInfo } from 'node:net';
import { serve } from '@hono/node-server';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterEach, describe, expect, it } from 'vitest';
import { loadPlaybooks, parseSkill } from '../apps/mcp/src/playbooks';
import { setup } from './helpers';

let t: Awaited<ReturnType<typeof setup>>;
afterEach(async () => t?.close());

const ALL_SCOPES = ['apps:read', 'apps:write', 'metrics:read', 'campaigns:read', 'campaigns:write', 'reviews:read', 'reviews:write', 'content:read', 'content:write', 'connections:read', 'connections:write', 'sync:run', 'audit:read'];

describe('playbooks', () => {
  const playbooks = loadPlaybooks();

  it('are valid skills', () => {
    expect(playbooks.map((p) => p.name)).toEqual(['creative-fatigue', 'new-country-launch', 'review-triage', 'weekly-growth-report']);
    for (const p of playbooks) {
      expect(p.description.length, p.name).toBeLessThanOrEqual(1024);
      expect(p.body.length, p.name).toBeGreaterThan(300);
    }
    expect(parseSkill('no frontmatter')).toBeNull();
    expect(parseSkill('---\nname: Bad Name\ndescription: x\n---\nbody')).toBeNull();
  });

  it('only use tools the MCP server has, and show up as prompts', async () => {
    t = await setup();
    await t.req('POST', '/v1/auth/signup', { email: 'owner@studio.dev', password: '12345678' });
    const key = (await t.req('POST', '/v1/api-keys', { name: 'claude', scopes: ALL_SCOPES })).json.key;
    const server = serve({ fetch: t.app.fetch, port: 0 });
    await new Promise((r) => server.once('listening', r));
    const port = (server.address() as AddressInfo).port;
    const client = new Client({ name: 'qa', version: '1.0.0' });
    try {
      await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${key}` } } }));
      const tools = new Set((await client.listTools()).tools.map((x) => x.name));
      for (const p of playbooks) {
        // Every `snake_case` identifier in backticks that ends like a tool name must be a real tool.
        const mentioned = [...p.body.matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)].map((m) => m[1]!);
        const toolLike = mentioned.filter((n) => /^(list|get|query|create|pause|resume|set|render|publish|reply|preview|cancel|sync|whoami)_/.test(n));
        expect(toolLike.length, p.name).toBeGreaterThanOrEqual(2);
        expect(toolLike.filter((n) => !tools.has(n)), p.name).toEqual([]);
      }

      const { prompts } = await client.listPrompts();
      expect(prompts.map((x) => x.name).sort()).toEqual(playbooks.map((p) => p.name));
      const got = await client.getPrompt({ name: 'new-country-launch', arguments: { request: 'Habits in DE, $40/day' } });
      const text = (got.messages[0]!.content as { text: string }).text;
      expect(text).toMatch(/^Inputs:/m);
      expect(text).toMatch(/## The user's request\n\nHabits in DE, \$40\/day$/);
    } finally {
      await client.close();
      server.close();
    }
  });
});
