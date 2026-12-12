import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDb } from '@orbitry/db';
import { afterEach, describe, expect, it } from 'vitest';
import { setup } from './helpers';

let t: Awaited<ReturnType<typeof setup>> | undefined;
afterEach(async () => {
  await t?.close();
  t = undefined;
});

async function otherSession() {
  const res = await t!.app.request('/v1/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-orbitry-client': 'test' },
    body: JSON.stringify({ email: 'a@b.co', password: '12345678' }),
  });
  return res.headers.get('set-cookie')!.split(';')[0]!;
}
const meWith = (cookie: string) => t!.req('GET', '/v1/me', undefined, { cookie }).then((r) => r.status);

describe('account', () => {
  it('renames the user and the workspace', async () => {
    t = await setup();
    await t!.req('POST', '/v1/auth/signup', { email: 'a@b.co', password: '12345678', name: 'Ada' });
    expect((await t!.req('PATCH', '/v1/me', { name: 'Ada L.' })).json).toEqual({ name: 'Ada L.' });
    expect((await t!.req('PATCH', '/v1/workspace', { name: 'Studio' })).json).toEqual({ name: 'Studio' });
    const me = (await t!.req('GET', '/v1/me')).json;
    expect(me.user.name).toBe('Ada L.');
    expect(me.workspaces[0].name).toBe('Studio');
    expect((await t!.req('PATCH', '/v1/me', { name: ' ' })).status).toBe(400);
  });

  it('changes the password and signs out every other session', async () => {
    t = await setup();
    await t!.req('POST', '/v1/auth/signup', { email: 'a@b.co', password: '12345678' });
    const other = await otherSession();
    expect(await meWith(other)).toBe(200);

    expect((await t!.req('POST', '/v1/me/password', { current: 'wrong-one', next: 'abcdefgh' })).status).toBe(400);
    expect((await t!.req('POST', '/v1/me/password', { current: '12345678', next: 'short' })).status).toBe(400);
    expect((await t!.req('POST', '/v1/me/password', { current: '12345678', next: 'abcdefgh' })).status).toBe(204);

    expect(await meWith(other)).toBe(401);
    expect((await t!.req('GET', '/v1/me')).status).toBe(200);
    expect((await t!.req('POST', '/v1/auth/login', { email: 'a@b.co', password: '12345678' })).status).toBe(401);
    expect((await t!.req('POST', '/v1/auth/login', { email: 'a@b.co', password: 'abcdefgh' })).status).toBe(200);
  });

  it('signs out other sessions on request', async () => {
    t = await setup();
    await t!.req('POST', '/v1/auth/signup', { email: 'a@b.co', password: '12345678' });
    const other = await otherSession();
    expect((await t!.req('POST', '/v1/me/sign-out-others', {})).status).toBe(204);
    expect(await meWith(other)).toBe(401);
    expect((await t!.req('GET', '/v1/me')).status).toBe(200);
  });

  it('keeps account routes away from API keys and members', async () => {
    t = await setup();
    await t!.req('POST', '/v1/auth/signup', { email: 'a@b.co', password: '12345678' });
    const key = (await t!.req('POST', '/v1/api-keys', { name: 'k', scopes: ['apps:read', 'apps:write'] })).json;
    const auth = { authorization: `Bearer ${key.key ?? key.token}` };
    expect((await t!.req('PATCH', '/v1/me', { name: 'x' }, { ...auth, cookie: '' })).status).toBe(403);
    expect((await t!.req('PATCH', '/v1/workspace', { name: 'x' }, { ...auth, cookie: '' })).status).toBe(403);
  });
});

describe('setup checklist', () => {
  it('tracks what a workspace has set up', async () => {
    t = await setup();
    await t!.req('POST', '/v1/auth/signup', { email: 'a@b.co', password: '12345678' });
    const done = async () => Object.fromEntries((await t!.req('GET', '/v1/setup')).json.steps.map((s: { id: string; done: boolean }) => [s.id, s.done]));
    expect(await done()).toMatchObject({ app: false, store: false, revenue: false, goal: false, team: false });

    const app = (await t!.req('POST', '/v1/apps', { name: 'Habit' })).json;
    await t!.req('POST', '/v1/goals', { appId: app.id, metric: 'revenue', target: 1000 });
    await t!.req('POST', '/v1/invites', { email: 'b@b.co', role: 'member' });
    const s = await t!.req('GET', '/v1/setup');
    expect(s.json).toMatchObject({ total: 9 });
    expect(await done()).toMatchObject({ app: true, goal: true, team: true, store: false, revenue: false });
  });
});

describe('embedded database lock', () => {
  it('refuses a second process on the same data dir and clears its own lock', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'orbitry-lock-'));
    const data = join(dir, 'pglite');
    try {
      // A live process that is not us: the parent of this test runner.
      writeFileSync(`${data}.lock`, String(process.ppid));
      expect(() => createDb({ dataDir: data })).toThrow(/in use by process/);

      // A stale lock from a dead process is taken over.
      writeFileSync(`${data}.lock`, '999999');
      const db = createDb({ dataDir: data });
      await db.migrate();
      await db.close();
      expect(existsSync(`${data}.lock`)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
