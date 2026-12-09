import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkConnector, checkSyncResult, defineConnector, silentLogger } from '@orbitry/connector-sdk';
import { builtinConnectors, loadRegistry } from '@orbitry/registry';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { connector as template } from '../templates/connector/src/index';
import { setup } from './helpers';

let t: Awaited<ReturnType<typeof setup>> | undefined;
afterEach(async () => {
  await t?.close();
  t = undefined;
});

const community = defineConnector({
  id: 'acme-analytics',
  name: 'Acme Analytics',
  description: 'Daily users from Acme.',
  category: 'analytics',
  author: 'Acme',
  version: '1.2.0',
  capabilities: ['read:metrics'],
  scope: 'app',
  credentialsSchema: z.object({ apiKey: z.string() }),
  configSchema: z.object({}),
  async sync() {
    return { metrics: [{ date: '2026-12-01', metric: 'active_users', value: 5, mode: 'set' }] };
  },
});

describe('connector contract', () => {
  it('every built-in connector passes', () => {
    for (const c of builtinConnectors) expect(checkConnector(c), c.id).toEqual([]);
  });

  it('explains what is wrong', () => {
    const bad = { ...community, id: 'Bad Id', capabilities: ['read:metrics', 'publish:content', 'teleport'], sync: undefined, category: 'toys' };
    expect(checkConnector(bad)).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^id:/),
        expect.stringMatching(/^category/),
        'unknown capability teleport',
        'capability read:metrics is declared but its implementation is missing',
        'capability publish:content is declared but its implementation is missing',
      ]),
    );
    expect(checkSyncResult({ metrics: [{ date: '12/01/2026', metric: 'vibes' as never, value: NaN, mode: 'set', country: 'tr' }] })).toHaveLength(4);
  });

  it('the scaffold template passes and maps its sample', async () => {
    // The raw template keeps its __ID__ placeholder; the scaffold test below fills it in.
    expect(checkConnector({ ...template, id: 'template' })).toEqual([]);
    const fetch = (async () => Response.json({ days: [{ date: '2026-12-01', active: 1, new: 1 }] })) as unknown as typeof globalThis.fetch;
    const range = { from: '2026-12-01', to: '2026-12-01' };
    const res = await template.sync!({ credentials: { apiKey: 'k'.repeat(12) }, config: { projectId: 'p' }, range, fetch, logger: silentLogger });
    expect(checkSyncResult(res, range)).toEqual([]);
  });
});

describe('community connectors', () => {
  it('load next to the built-ins and show in the catalogue with their source', async () => {
    const registry = await loadRegistry(['orbitry-connector-acme'], async () => ({ default: community, connector: community }));
    expect(registry.get('acme-analytics')).toBe(community);
    expect(registry.size).toBe(builtinConnectors.length + 1);
    t = await setup({ registry });
    await t.req('POST', '/v1/auth/signup', { email: 'owner@studio.dev', password: '12345678' });
    const list = (await t.req('GET', '/v1/connectors')).json.data as any[];
    expect(list.find((c) => c.id === 'acme-analytics')).toMatchObject({ source: 'orbitry-connector-acme', author: 'Acme', version: '1.2.0', category: 'analytics' });
    expect(list.find((c) => c.id === 'meta-ads')).toMatchObject({ source: 'builtin', category: 'ads', capabilities: expect.arrayContaining(['write:campaigns']) });
  });

  it('fail boot with a readable message', async () => {
    await expect(loadRegistry(['x'], async () => ({ default: { ...community, id: 'meta-ads' } }))).rejects.toThrow(/Duplicate connector id: meta-ads/);
    await expect(loadRegistry(['x'], async () => ({ default: { ...community, scope: 'galaxy' } }))).rejects.toThrow(/invalid:\n- scope/);
    await expect(loadRegistry(['x'], async () => ({ nothing: 1 }))).rejects.toThrow(/exports no connector/);
    await expect(loadRegistry(['./does-not-exist.ts'])).rejects.toThrow(/Could not load connector package/);
  });

  it('scaffolds a package that loads from a path', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'orb-conn-'));
    try {
      execFileSync(process.execPath, ['--import', 'tsx', 'scripts/new-connector.ts', 'acme-stats', 'Acme Stats', 'Acme', '--out', dir], { stdio: 'pipe' });
      const registry = await loadRegistry([join(dir, 'acme-stats', 'src', 'index.ts')]);
      expect(registry.get('acme-stats')).toMatchObject({ name: 'Acme Stats', author: 'Acme' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
