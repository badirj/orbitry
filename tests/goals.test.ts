import { tables } from '@orbitry/db';
import { monthOf, project } from '@orbitry/core';
import { addDays } from '../packages/core/src/services/metrics';
import { afterEach, describe, expect, it } from 'vitest';
import { setup } from './helpers';

let t: Awaited<ReturnType<typeof setup>>;
afterEach(async () => t?.close());

const yesterday = () => addDays(new Date().toISOString().slice(0, 10), -1);
const daysInMonth = () => monthOf(new Date().toISOString().slice(0, 10)).days;
let n = 0;
async function seed(workspaceId: string, appId: string, metric: string, value: number) {
  const rows = Array.from({ length: 40 }, (_, i) => ({ id: `met_g${n++}`, workspaceId, appId, date: addDays(yesterday(), -i), source: 'sandbox', metric, value }));
  await t.core.ctx.db.insert(tables.dailyMetrics).values(rows);
}
async function workspace() {
  await t.req('POST', '/v1/auth/signup', { email: 'a@b.co', password: '12345678' });
  const me = (await t.req('GET', '/v1/me')).json;
  const app = (await t.req('POST', '/v1/apps', { name: 'Habit' })).json;
  return { ws: me.workspaceId as string, app: app.id as string };
}

describe('goal projection', () => {
  const base = { daysLeft: 20, daysGone: 10 };
  it('projects sums from the recent daily rate', () => {
    const p = project({ ...base, metric: 'revenue', target: 3000, actual: { revenue: 1000 }, rate: { revenue: 100 } });
    expect(p).toMatchObject({ actual: 1000, forecast: 3000, status: 'on_track', perDay: 100 });
    expect(project({ ...base, metric: 'revenue', target: 3200, actual: { revenue: 1000 }, rate: { revenue: 100 } }).status).toBe('at_risk');
    expect(project({ ...base, metric: 'revenue', target: 5000, actual: { revenue: 1000 }, rate: { revenue: 100 } }).status).toBe('off_track');
    expect(project({ ...base, metric: 'revenue', target: 900, actual: { revenue: 1000 }, rate: { revenue: 100 } }).status).toBe('achieved');
  });

  it('treats spend as a budget and CPI as a cap', () => {
    expect(project({ ...base, metric: 'spend', target: 3000, actual: { spend: 1000 }, rate: { spend: 90 } }).status).toBe('on_track');
    expect(project({ ...base, metric: 'spend', target: 2900, actual: { spend: 1000 }, rate: { spend: 100 } }).status).toBe('at_risk');
    expect(project({ ...base, metric: 'spend', target: 900, actual: { spend: 1000 }, rate: { spend: 0 } }).status).toBe('off_track');
    const cpi = project({ ...base, metric: 'cpi', target: 2, actual: { spend: 1000, ad_installs: 400 }, rate: { spend: 100, ad_installs: 40 } });
    expect(cpi.forecast).toBeCloseTo(2.5);
    expect(cpi.status).toBe('off_track');
    expect(cpi.perDay).toBeNull();
  });

  it('projects ROAS from revenue and spend', () => {
    const r = project({ ...base, metric: 'roas', target: 1.5, actual: { revenue: 1500, spend: 1000 }, rate: { revenue: 150, spend: 100 } });
    expect(r.forecast).toBeCloseTo(1.5);
    expect(r.status).toBe('on_track');
  });

  it('knows month lengths', () => {
    expect(monthOf('2026-02-10')).toEqual({ from: '2026-02-01', to: '2026-02-28', days: 28 });
    expect(monthOf('2028-02-29').days).toBe(29);
    expect(monthOf('2026-12-31').to).toBe('2026-12-31');
  });
});

describe('goals', () => {
  it('creates, updates in place, reports progress and deletes', async () => {
    t = await setup();
    const { ws, app } = await workspace();
    await seed(ws, app, 'revenue', 100);
    const target = 100 * daysInMonth() + 1; // the pace lands just short
    const g = (await t.req('POST', '/v1/goals', { metric: 'revenue', target, appId: app })).json;
    expect(g).toMatchObject({ metric: 'revenue', direction: 'at_least', status: 'at_risk', target });
    expect(g.forecast).toBeCloseTo(100 * daysInMonth());
    expect(g.daily).toHaveLength(g.daysGone);

    const again = (await t.req('POST', '/v1/goals', { metric: 'revenue', target: 10, appId: app })).json;
    expect(again.id).toBe(g.id);
    expect((await t.req('GET', '/v1/goals')).json.data).toHaveLength(1);

    expect((await t.req('POST', '/v1/goals', { metric: 'revenue', target: -5 })).status).toBe(400);
    expect((await t.req('POST', '/v1/goals', { metric: 'revenue', target: 5, appId: 'app_nope' })).status).toBe(404);

    expect((await t.req('DELETE', `/v1/goals/${g.id}`)).status).toBe(204);
    expect((await t.req('GET', '/v1/goals')).json.data).toHaveLength(0);
  });

  it('flags an overspent budget in the insights feed and the weekly report', async () => {
    t = await setup();
    const { ws, app } = await workspace();
    await seed(ws, app, 'spend', 50);
    const g = (await t.req('POST', '/v1/goals', { metric: 'spend', target: 10 })).json;
    expect(g.status).toBe('off_track');
    await t.req('POST', '/v1/insights/run');
    const found = (await t.req('GET', '/v1/insights')).json.data.find((i: any) => i.kind === 'goal');
    if (g.daysGone) {
      expect(found).toMatchObject({ severity: 'bad', title: 'Ad spend budget is over its limit' });
      expect((await t.req('POST', '/v1/insights/run')).json.added).toBe(0);
    }
    const report = (await t.req('POST', '/v1/reports', { week: 'last' })).json;
    expect(report.data.goals[0]).toMatchObject({ metric: 'spend', status: 'off_track' });
  });
});
