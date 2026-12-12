import { afterEach, describe, expect, it } from 'vitest';
import { setup } from './helpers';

let t: Awaited<ReturnType<typeof setup>>;
afterEach(async () => {
  await t?.close();
  t = undefined as never;
});

describe('demo sign-in', () => {
  it('is off unless the server turns it on', async () => {
    t = await setup();
    expect((await t.req('GET', '/v1/auth/options')).json).toMatchObject({ demoLogin: false });
    expect((await t.req('POST', '/v1/auth/demo')).status).toBe(404);
  });

  it('signs in as one shared demo user and never creates a second', async () => {
    t = await setup({ demoLogin: true });
    expect((await t.req('GET', '/v1/auth/options')).json).toMatchObject({ demoLogin: true });
    const first = await t.req('POST', '/v1/auth/demo');
    expect(first.status).toBe(200);
    const me = (await t.req('GET', '/v1/me')).json;
    expect(me.user.email).toBe('demo@example.com');
    expect(me.workspaces[0].name).toBe('Demo Studio');
    const again = await t.req('POST', '/v1/auth/demo');
    expect(again.json.userId).toBe(first.json.userId);
    // The demo password is random: nobody can sign in to it with a guess.
    expect((await t.req('POST', '/v1/auth/login', { email: 'demo@example.com', password: 'demo1234' })).status).toBe(401);
  });
});
