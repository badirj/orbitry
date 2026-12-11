import { tables } from '@orbitry/db';
import { difficultyOf, diffListing, type AiProvider, type AiRequest } from '@orbitry/core';
import { afterEach, describe, expect, it } from 'vitest';
import { setup } from './helpers';

let t: Awaited<ReturnType<typeof setup>>;
afterEach(async () => {
  await t?.close();
  t = undefined as never;
});

/** A tiny fake App Store. `state` is mutable so tests can ship a new version between snapshots. */
function fakeStore() {
  const state = {
    search: {
      'habit tracker': [900, 222, 111, 333, ...Array.from({ length: 50 }, (_, i) => 1000 + i)],
      'streak app': [555],
    } as Record<string, number[]>,
    apps: {
      '111': { trackName: 'Habits', version: '1.0', averageUserRating: 4.5, userRatingCount: 1000, price: 0 },
      '222': { trackName: 'Streaks', version: '5.1', averageUserRating: 4.8, userRatingCount: 50_000, price: 4.99 },
    } as Record<string, Record<string, unknown>>,
    calls: [] as string[],
  };
  const f = (async (input: string | URL) => {
    const url = new URL(String(input));
    state.calls.push(url.toString());
    if (url.pathname === '/search') {
      const ids = state.search[url.searchParams.get('term') ?? ''] ?? [];
      return Response.json({ results: ids.map((id) => ({ trackId: id, trackName: `App ${id}`, userRatingCount: id === 900 ? 2_000_000 : 5000 })) });
    }
    if (url.pathname === '/lookup') {
      const ids = (url.searchParams.get('id') ?? '').split(',');
      return Response.json({ results: ids.filter((id) => state.apps[id]).map((id) => ({ trackId: Number(id), ...state.apps[id], screenshotUrls: ['a.png'], releaseNotes: `Notes ${state.apps[id]!.version}` })) });
    }
    return new Response('nope', { status: 404 });
  }) as typeof fetch;
  return { state, f };
}

async function workspace(f: typeof fetch, ai?: AiProvider) {
  t = await setup({ fetch: f, ai });
  await t.req('POST', '/v1/auth/signup', { email: 'owner@studio.dev', password: '12345678' });
  const app = (await t.req('POST', '/v1/apps', { name: 'Habits', iosAppStoreId: '111' })).json;
  await t.req('POST', '/v1/competitors', { name: 'Streaks', iosAppStoreId: '222', appId: app.id });
  return app.id as string;
}

describe('App Store keyword tracking', () => {
  it('records your rank and competitors\' ranks, difficulty and the leaders', async () => {
    const { f } = fakeStore();
    const appId = await workspace(f);
    const add = await t.req('POST', '/v1/aso/keywords', { appId, terms: ['Habit Tracker', 'streak app', 'habit tracker'], country: 'de' });
    expect(add.status).toBe(201);
    expect(add.json.added).toBe(2);

    const res = (await t.req('GET', `/v1/aso/keywords?appId=${appId}`)).json;
    expect(res.competitors.map((c: { name: string }) => c.name)).toEqual(['Streaks']);
    const habit = res.data.find((k: { term: string }) => k.term === 'habit tracker');
    expect(habit).toMatchObject({ country: 'DE', rank: 3, competitors: [{ name: 'Streaks', rank: 2 }] });
    expect(habit.leaders[0]).toMatchObject({ iosAppStoreId: '900' });
    expect(habit.difficulty).toBeGreaterThan(50);
    expect(habit.series.at(-1).rank).toBe(3);
    const streak = res.data.find((k: { term: string }) => k.term === 'streak app');
    expect(streak.rank).toBeNull();

    // Moving up shows as a positive change against a week ago.
    await t.handle.db.update(tables.asoRanks).set({ date: new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10) as never, rank: 9 });
    await t.req('POST', '/v1/aso/refresh', { appId });
    const after = (await t.req('GET', `/v1/aso/keywords?appId=${appId}`)).json.data.find((k: { term: string }) => k.term === 'habit tracker');
    expect(after.change).toBe(6);

    expect((await t.req('DELETE', `/v1/aso/keywords/${streak.id}`)).status).toBe(200);
    expect((await t.req('GET', `/v1/aso/keywords?appId=${appId}`)).json.data).toHaveLength(1);
  });

  it('needs an App Store id and the intel scopes', async () => {
    const { f } = fakeStore();
    await workspace(f);
    const other = (await t.req('POST', '/v1/apps', { name: 'No store id' })).json;
    expect((await t.req('POST', '/v1/aso/keywords', { appId: other.id, terms: ['x y'] })).status).toBe(400);
    const key = (await t.req('POST', '/v1/api-keys', { name: 'r', scopes: ['intel:read'] })).json.key as string;
    expect((await t.req('POST', '/v1/aso/keywords', { appId: other.id, terms: ['abc'] }, { authorization: `Bearer ${key}` })).status).toBe(403);
  });

  it('turns daily listing snapshots into a change feed', async () => {
    const { state, f } = fakeStore();
    await workspace(f);
    const first = await t.core.aso.runDue();
    expect(first.events).toBe(0);
    const listings = (await t.req('GET', '/v1/aso/listings')).json.data;
    expect(listings.map((x: { name: string; mine: boolean }) => [x.name, x.mine])).toEqual([
      ['Habits', true],
      ['Streaks', false],
    ]);

    // Next day the competitor ships 5.2 and drops its price.
    await t.handle.db.update(tables.storeSnapshots).set({ date: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10) as never });
    state.apps['222'] = { ...state.apps['222'], version: '5.2', price: 2.99 };
    const second = await t.core.aso.runDue();
    expect(second.events).toBe(2);
    const feed = (await t.req('GET', '/v1/aso/events')).json.data;
    expect(feed.map((e: { kind: string }) => e.kind).sort()).toEqual(['price', 'version']);
    expect(feed.find((e: { kind: string }) => e.kind === 'version')).toMatchObject({ appName: 'Streaks', fromValue: '5.1', toValue: '5.2', detail: 'Notes 5.2', mine: false });
    // Same day again: nothing new, nothing duplicated.
    await t.core.aso.refresh({ type: 'system', workspaceId: feed[0].workspaceId });
    expect((await t.req('GET', '/v1/aso/events')).json.data).toHaveLength(2);
  });

  it('suggests new keywords with the store listing fenced as data', async () => {
    const { f } = fakeStore();
    const seen: AiRequest<any>[] = [];
    const ai: AiProvider = {
      model: 'fake',
      async generate(req) {
        seen.push(req);
        return req.schema.parse({
          keywords: [
            { term: 'Habit  Tracker', intent: 'category', why: 'core' },
            { term: 'daily routine', intent: 'feature', why: 'x' },
            { term: 'daily routine', intent: 'feature', why: 'dupe' },
          ],
        }) as never;
      },
    };
    const appId = await workspace(f, ai);
    await t.req('POST', '/v1/aso/keywords', { appId, terms: ['habit tracker'] });
    const res = await t.req('POST', '/v1/ai/keywords', { appId });
    expect(res.status).toBe(200);
    // Already tracked and duplicate terms are dropped.
    expect(res.json.keywords.map((k: { term: string }) => k.term)).toEqual(['daily routine']);
    expect(seen[0]!.prompt).toContain('<tracked>\nhabit tracker\n</tracked>');
    expect(seen[0]!.prompt).toContain('- Streaks');
  });

  it('scores difficulty and diffs listings', () => {
    expect(difficultyOf([])).toBe(0);
    expect(difficultyOf(Array(10).fill({ userRatingCount: 1_000_000 }))).toBe(100);
    expect(difficultyOf(Array(10).fill({ userRatingCount: 1000 }))).toBe(50);
    const base = { name: 'A', version: '1', rating: 4.5, ratingCount: 10, price: 0, screenshotUrls: ['a'] };
    expect(diffListing(base, base)).toEqual([]);
    expect(diffListing(base, { ...base, rating: 4.52 })).toEqual([]);
    expect(diffListing(base, { ...base, rating: 4.3, name: 'B', screenshotUrls: ['b'] }).map((x) => x.kind)).toEqual(['name', 'rating', 'screenshots']);
  });
});
