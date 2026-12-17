import { tables } from '@orbitry/db';
import { addDays } from '../packages/core/src/services/metrics';
import { anomaly, weekStart, type AiProvider, type AiRequest } from '@orbitry/core';
import { afterEach, describe, expect, it } from 'vitest';
import { setup } from './helpers';

let t: Awaited<ReturnType<typeof setup>>;
afterEach(async () => t?.close());

const day = () => addDays(new Date().toISOString().slice(0, 10), -1);
let n = 0;

/** Write daily rows straight into the metrics table: value(i) for the 29 days ending yesterday. */
async function seed(workspaceId: string, appId: string, metric: string, value: (i: number) => number, extra: { source?: string; campaignId?: string } = {}) {
  const rows = Array.from({ length: 29 }, (_, i) => ({
    id: `met_t${n++}`,
    workspaceId,
    appId,
    date: addDays(day(), i - 28),
    source: extra.source ?? 'sandbox',
    campaignId: extra.campaignId ?? '',
    metric,
    value: value(i),
  }));
  await t.core.ctx.db.insert(tables.dailyMetrics).values(rows);
}

async function workspace() {
  await t.req('POST', '/v1/auth/signup', { email: 'a@b.co', password: '12345678' });
  const me = (await t.req('GET', '/v1/me')).json;
  const app = (await t.req('POST', '/v1/apps', { name: 'Habit' })).json;
  return { ws: me.workspaceId as string, app: app.id as string };
}

describe('anomaly detection', () => {
  it('needs both a large z-score and a large relative move', () => {
    const flat = Array.from({ length: 28 }, (_, i) => 100 + (i % 2 ? 5 : -5));
    expect(anomaly(flat, 180)?.change).toBeCloseTo(0.8);
    expect(anomaly(flat, 112)).toBeNull(); // within noise
    expect(anomaly(flat.map((v) => v * 0 + 100), 100)).toBeNull();
    expect(anomaly(flat.slice(0, 5), 500)).toBeNull(); // too little history
  });

  it('weeks start on Monday', () => {
    expect(weekStart('2026-12-10')).toBe('2026-12-07'); // Thursday
    expect(weekStart('2026-12-07')).toBe('2026-12-07');
    expect(weekStart('2026-12-13')).toBe('2026-12-07'); // Sunday
  });
});

describe('insights', () => {
  it('flags a revenue drop once, marks it bad, and skips tiny series', async () => {
    t = await setup();
    const { ws, app } = await workspace();
    await seed(ws, app, 'revenue', (i) => (i === 28 ? 40 : 200 + (i % 3) * 10));
    await seed(ws, app, 'installs', (i) => (i === 28 ? 30 : 2)); // mean below the floor

    const first = (await t.req('POST', '/v1/insights/run')).json;
    expect(first.added).toBe(1);
    const again = (await t.req('POST', '/v1/insights/run')).json;
    expect(again.added).toBe(0); // idempotent

    const list = (await t.req('GET', '/v1/insights?status=open')).json;
    expect(list.unread).toBe(1);
    const i = list.data[0];
    expect(i).toMatchObject({ kind: 'anomaly', severity: 'bad', metric: 'revenue', appId: app });
    expect(i.title).toContain('dropped');
    expect(i.data.series).toHaveLength(29);

    await t.req('POST', '/v1/insights/seen');
    expect((await t.req('GET', '/v1/insights')).json.unread).toBe(0);
    await t.req('PATCH', `/v1/insights/${i.id}`, { status: 'dismissed' });
    expect((await t.req('GET', '/v1/insights?status=open')).json.data).toHaveLength(0);
  });

  it('treats a spend spike as a warning, not good news', async () => {
    t = await setup();
    const { ws, app } = await workspace();
    await seed(ws, app, 'spend', (i) => (i === 28 ? 500 : 100 + (i % 2) * 8));
    await t.req('POST', '/v1/insights/run');
    const [i] = (await t.req('GET', '/v1/insights')).json.data;
    expect(i).toMatchObject({ metric: 'spend', severity: 'warn' });
  });

  it('detects creative fatigue on an active campaign', async () => {
    t = await setup();
    const { ws, app } = await workspace();
    const con = (await t.req('POST', '/v1/connections', { provider: 'sandbox', appId: app, name: 'S', credentials: {}, config: { seed: 'x' } })).json;
    await t.core.ctx.db.insert(tables.campaigns).values({ id: 'cmp_fat', workspaceId: ws, appId: app, connectionId: con.id, provider: 'meta-ads', externalId: 'ext1', name: 'Summer UA', status: 'active' } as never);
    await seed(ws, app, 'impressions', () => 2000, { source: 'meta-ads', campaignId: 'ext1' });
    await seed(ws, app, 'clicks', (i) => (i >= 26 ? 20 : 40), { source: 'meta-ads', campaignId: 'ext1' }); // CTR halves
    await seed(ws, app, 'spend', () => 50, { source: 'meta-ads', campaignId: 'ext1' });
    await t.req('POST', '/v1/insights/run');
    const fat = (await t.req('GET', '/v1/insights')).json.data.find((x: any) => x.kind === 'fatigue');
    expect(fat).toMatchObject({ severity: 'bad', title: 'Creative fatigue in Summer UA' });
    expect(fat.data.drop).toBeCloseTo(0.5);
  });

  it('warns about a failing source', async () => {
    t = await setup();
    const { ws, app } = await workspace();
    const con = (await t.req('POST', '/v1/connections', { provider: 'sandbox', appId: app, name: 'Sandbox', credentials: {}, config: { seed: 'x' } })).json;
    await t.core.ctx.db.update(tables.connections).set({ lastError: 'token expired' }).where((await import('drizzle-orm')).eq(tables.connections.id, con.id));
    await t.req('POST', '/v1/insights/run');
    const s = (await t.req('GET', '/v1/insights')).json.data.find((x: any) => x.kind === 'stale');
    expect(s.title).toBe('Sandbox is failing to sync');
    expect(s.body).toContain('token expired');
    expect(ws).toBeTruthy();
  });

  it('keeps one card per broken source and closes it once the source syncs again', async () => {
    t = await setup();
    const { eq } = await import('drizzle-orm');
    const { ws, app } = await workspace();
    const con = (await t.req('POST', '/v1/connections', { provider: 'sandbox', appId: app, name: 'Sandbox', credentials: {}, config: { seed: 'x' } })).json;
    await t.core.ctx.db.update(tables.connections).set({ lastError: 'token expired' }).where(eq(tables.connections.id, con.id));
    // A card left from an earlier day, in the old one-per-day format.
    await t.core.ctx.db.insert(tables.insights).values({ id: 'isg_old', workspaceId: ws, appId: app, kind: 'stale', severity: 'warn', title: 'Sandbox is failing to sync', body: 'old', data: { connectionId: con.id }, dedupeKey: `stale:${con.id}:2026-01-01` } as never);
    await t.req('POST', '/v1/insights/run');
    await t.req('POST', '/v1/insights/run');
    const open = async () => (await t.req('GET', '/v1/insights?status=open')).json.data.filter((x: any) => x.kind === 'stale');
    expect((await open()).map((x: any) => x.id)).toHaveLength(1);
    expect((await open())[0].id).not.toBe('isg_old');

    await t.core.ctx.db.update(tables.connections).set({ lastError: null, lastSyncedAt: new Date() }).where(eq(tables.connections.id, con.id));
    await t.req('POST', '/v1/insights/run');
    expect(await open()).toHaveLength(0);
  });

  it('builds a weekly report and narrates it only on request', async () => {
    const seen: AiRequest<any>[] = [];
    const ai: AiProvider = {
      model: 'fake',
      async generate(req) {
        seen.push(req);
        return req.schema.parse({ headline: 'Revenue up', summary: 's', wins: ['w'], risks: [], next: ['n'] }) as never;
      },
    };
    t = await setup({ ai });
    const { app } = await workspace();
    const con = (await t.req('POST', '/v1/connections', { provider: 'sandbox', appId: app, name: 'S', credentials: {}, config: { seed: 'r' } })).json;
    await t.req('POST', `/v1/connections/${con.id}/sync`, {});

    const r = (await t.req('POST', '/v1/reports', { week: 'last' })).json;
    expect(r.periodFrom).toBe(weekStart(r.periodFrom));
    expect(r.data.totals.revenue.value).toBeGreaterThan(0);
    expect(r.data.apps[0].name).toBe('Habit');
    expect(r.narrative).toBeNull();
    expect(seen).toHaveLength(0);

    const again = (await t.req('POST', '/v1/reports', { week: 'last' })).json;
    expect(again.id).toBe(r.id); // one report per week
    const narrated = (await t.req('POST', `/v1/reports/${r.id}/narrative`, {})).json;
    expect(narrated.narrative.headline).toBe('Revenue up');
    expect(seen[0]!.prompt).toContain('<report>');
    expect((await t.req('GET', '/v1/reports')).json.data).toHaveLength(1);
  });

  it('sends last week’s report from the worker once', async () => {
    t = await setup();
    await workspace();
    expect((await t.core.insights.runDue()).reports).toBe(1);
    expect((await t.core.insights.runDue()).reports).toBe(0);
  });
});
