import { afterEach, describe, expect, it } from 'vitest';
import { slotInstants, zonedToUtc } from '../packages/core/src/services/calendar';
import { setup } from './helpers';

let t: Awaited<ReturnType<typeof setup>>;
afterEach(async () => t?.close());

describe('posting slots', () => {
  it('converts wall time in a timezone to UTC, across DST', () => {
    expect(zonedToUtc(2026, 12, 10, 9, 0, 'Europe/Istanbul').toISOString()).toBe('2026-12-10T06:00:00.000Z');
    expect(zonedToUtc(2026, 1, 15, 9, 0, 'America/New_York').toISOString()).toBe('2026-01-15T14:00:00.000Z');
    expect(zonedToUtc(2026, 7, 15, 9, 0, 'America/New_York').toISOString()).toBe('2026-07-15T13:00:00.000Z');
  });

  it('lists slot instants in order', () => {
    const slots = slotInstants(
      { timezone: 'Europe/Istanbul', slots: [{ day: 4, time: '09:00' }, { day: 4, time: '18:30' }, { day: 5, time: '12:00' }] },
      new Date('2026-12-10T00:00:00Z'),
      new Date('2026-12-12T00:00:00Z'),
    );
    // 10 Dec 2026 is a Thursday.
    expect(slots.map((d) => d.toISOString())).toEqual(['2026-12-10T06:00:00.000Z', '2026-12-10T15:30:00.000Z', '2026-12-11T09:00:00.000Z']);
  });
});

describe('sandbox, home and calendar end to end', () => {
  async function bootstrap() {
    t = await setup();
    await t.req('POST', '/v1/auth/signup', { email: 'owner@studio.dev', password: '12345678' });
    const app = (await t.req('POST', '/v1/apps', { name: 'Habits' })).json;
    const con = await t.req('POST', '/v1/connections', { provider: 'sandbox', appId: app.id, credentials: {}, config: { seed: 'qa' } });
    expect(con.status).toBe(201);
    await t.req('POST', `/v1/connections/${con.json.id}/sync`);
    return { appId: app.id as string, connectionId: con.json.id as string };
  }

  it('fills Home with sandbox numbers', async () => {
    await bootstrap();
    const home = (await t.req('GET', '/v1/home')).json;
    expect(home.kpis.revenue.series).toHaveLength(14);
    expect(home.kpis.revenue.total).toBeGreaterThan(100);
    expect(home.kpis.spend.total).toBeGreaterThan(1000);
    expect(home.kpis.revenue.previous).toBeGreaterThan(0);
    expect(home.apps[0]).toMatchObject({ name: 'Habits' });
    expect((await t.req('GET', '/v1/campaigns')).json.data).toHaveLength(3);
  });

  it('queues, moves and publishes posts through the calendar', async () => {
    const { connectionId } = await bootstrap();
    await t.req('PUT', '/v1/calendar/posting', { timezone: 'Europe/Istanbul', slots: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, time: '09:00' })) });
    const mk = async (caption: string) => (await t.req('POST', '/v1/posts', { caption, targets: [{ connectionId }] })).json.id as string;
    const a = await mk('First');
    const b = await mk('Second');

    const qa = await t.req('POST', `/v1/posts/${a}/queue`);
    expect(qa.status).toBe(202);
    const qb = (await t.req('POST', `/v1/posts/${b}/queue`)).json;
    expect(new Date(qb.slot).getTime() - new Date(qa.json.slot).getTime()).toBe(86_400_000); // next day, same 09:00
    expect(new Date(qa.json.slot).getUTCHours()).toBe(6); // 09:00 Istanbul

    const from = new Date().toISOString();
    const to = new Date(Date.now() + 10 * 86_400_000).toISOString();
    const cal = (await t.req('GET', `/v1/calendar?from=${from}&to=${to}`)).json;
    expect(cal.posts.map((p: any) => [p.id, p.status])).toEqual([[a, 'scheduled'], [b, 'scheduled']]);
    expect(cal.freeSlots.length).toBeGreaterThan(5);
    expect(cal.freeSlots).not.toContain(qa.json.slot);

    // Drag b to an hour from now, then let the scheduler run past it.
    const soon = new Date(Date.now() + 3600_000).toISOString();
    expect((await t.req('POST', `/v1/posts/${b}/move`, { at: soon })).json.scheduledAt).toBe(soon);
    expect((await t.req('POST', `/v1/posts/${b}/move`, { at: '2020-01-01T00:00:00Z' })).status).toBe(400);
    await t.core.content.runDue(new Date(Date.now() + 2 * 3600_000));
    const post = (await t.req('GET', `/v1/posts/${b}`)).json;
    expect(post.status).toBe('published');
    expect(post.targets[0].url).toMatch(/^https:\/\/example\.com\/orbitry-sandbox\/sbx_/);

    const home = (await t.req('GET', '/v1/home')).json;
    expect(home.posting).toEqual({ streakWeeks: 1, publishedThisWeek: 1 });
    expect(home.upcoming.map((u: any) => u.id)).toEqual([a]);
  });

  it('moving a queued draft keeps its pending publish request in step', async () => {
    const { connectionId } = await bootstrap();
    await t.req('PATCH', '/v1/settings', { guardrails: { requireApprovalForUsers: true } });
    const id = (await t.req('POST', '/v1/posts', { caption: 'Needs approval', targets: [{ connectionId }] })).json.id;
    const q = (await t.req('POST', `/v1/posts/${id}/queue`)).json;
    expect(q.request.status).toBe('pending');
    const later = new Date(Date.now() + 5 * 86_400_000).toISOString();
    await t.req('POST', `/v1/posts/${id}/move`, { at: later });
    const req = (await t.req('GET', '/v1/actions?status=pending')).json.data.find((r: any) => r.targetId === id);
    expect(req.params.scheduledAt).toBe(later);
    // Moving only sends plannedAt: the caption must survive.
    expect((await t.req('GET', `/v1/posts/${id}`)).json.caption).toBe('Needs approval');
  });

  it('simulates publish failures in the sandbox', async () => {
    const { connectionId } = await bootstrap();
    const id = (await t.req('POST', '/v1/posts', { caption: 'x', targets: [{ connectionId, options: { simulate: 'failed' } }] })).json.id;
    await t.req('POST', '/v1/actions', { kind: 'content.publish', params: { postId: id } });
    await t.core.content.idle();
    const post = (await t.req('GET', `/v1/posts/${id}`)).json;
    expect(post.status).toBe('failed');
    expect(post.targets[0].error).toMatch(/simulated/);
  });
});

describe('Idempotency-Key', () => {
  it('replays the first answer and refuses reuse for another request', async () => {
    t = await setup();
    await t.req('POST', '/v1/auth/signup', { email: 'owner@studio.dev', password: '12345678' });
    const key = (await t.req('POST', '/v1/api-keys', { name: 'ci', scopes: ['apps:read', 'apps:write'] })).json.key;
    const h = { authorization: `Bearer ${key}`, 'idempotency-key': 'create-habits-0001' };
    const first = await t.req('POST', '/v1/apps', { name: 'Habits' }, h);
    const again = await t.req('POST', '/v1/apps', { name: 'Habits' }, h);
    expect(first.status).toBe(201);
    expect(again.status).toBe(201);
    expect(again.json.id).toBe(first.json.id);
    expect((await t.req('GET', '/v1/apps', undefined, { authorization: `Bearer ${key}` })).json.data).toHaveLength(1);
    expect((await t.req('POST', '/v1/apps', { name: 'Other' }, h)).status).toBe(409);
    // Failed validation is remembered too (4xx), but a new key runs again.
    expect((await t.req('POST', '/v1/apps', { name: '' }, { ...h, 'idempotency-key': 'bad-request-0001' })).status).toBe(400);
  });
});
