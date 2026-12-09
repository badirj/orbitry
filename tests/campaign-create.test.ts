import { afterEach, describe, expect, it } from 'vitest';
import { internals } from '../packages/connectors/meta-ads/src/index';
import { setup } from './helpers';

let t: Awaited<ReturnType<typeof setup>>;
afterEach(async () => t?.close());

const mp4 = new Uint8Array([0, 0, 0, 0x18, ...Buffer.from('ftypisom'), ...new Array(500).fill(1)]);

function fakeGraph() {
  const posts: { path: string; body: Record<string, string> }[] = [];
  let videoPolls = 0;
  const f = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const path = url.pathname.replace(/^\/v\d+\.\d+\//, '');
    if (init?.method === 'POST') {
      const body = Object.fromEntries(new URLSearchParams(String(init.body)));
      posts.push({ path, body });
      const ids: Record<string, string> = {
        'act_123/campaigns': '900',
        'act_123/adsets': '901',
        'act_123/advideos': '902',
        'act_123/adcreatives': '903',
        'act_123/ads': '904',
      };
      return Response.json({ id: ids[path] ?? 'x' });
    }
    if (path === 'act_123') return Response.json({ id: 'act_123', currency: 'EUR' });
    if (path === '902') {
      videoPolls++;
      return Response.json(videoPolls < 2 ? { status: { video_status: 'processing' } } : { status: { video_status: 'ready' }, picture: 'https://fb.test/thumb.jpg' });
    }
    return Response.json({ error: { message: `unexpected ${path}` } }, { status: 400 });
  }) as typeof fetch;
  return { f, posts };
}

describe('campaign creation', () => {
  it('creates a paused Meta app-install campaign after approval, in the background', async () => {
    internals.wait = async () => {};
    const g = fakeGraph();
    t = await setup({ fetch: g.f });
    await t.req('POST', '/v1/auth/signup', { email: 'owner@studio.dev', password: '12345678' });
    const app = await t.req('POST', '/v1/apps', { name: 'Habits', iosAppStoreId: '1234567890' });
    const con = await t.req('POST', '/v1/connections', {
      provider: 'meta-ads',
      appId: app.json.id,
      credentials: { accessToken: 'EAAG-test-token-0123456789' },
      config: { adAccountId: '123', fxRateToUsd: 1.1 },
      test: false,
    });
    const form = new FormData();
    form.append('file', new Blob([mp4]), 'promo.mp4');
    const key = (await t.req('POST', '/v1/api-keys', { name: 'growth agent', scopes: ['campaigns:read', 'campaigns:write', 'content:read', 'content:write'] })).json.key;
    const up = await t.app.request('/v1/assets', { method: 'POST', body: form, headers: { authorization: `Bearer ${key}` } });
    const asset = (await up.json()) as { id: string };

    const params = {
      connectionId: con.json.id,
      name: 'TR launch',
      platform: 'ios',
      countries: ['tr', 'de'],
      dailyBudgetUsd: 55,
      assetId: asset.id,
      primaryText: 'Build habits that stick',
      headline: 'Habits',
      options: { pageId: '555', applicationId: '777' },
    };
    const agent = (b: unknown) => t.req('POST', '/v1/actions', b, { authorization: `Bearer ${key}` });
    expect((await agent({ kind: 'campaign.create', params: { ...params, dailyBudgetUsd: 5000 } })).json.status).toBe('rejected');
    expect((await agent({ kind: 'campaign.create', params: { ...params, options: {} } })).status).toBe(400);
    const req = await agent({ kind: 'campaign.create', params, reason: 'Test Turkey and Germany' });
    expect(req.json.status).toBe('pending');
    expect(req.json.diff.countries).toEqual([null, 'TR, DE']);

    const approved = await t.req('POST', `/v1/actions/${req.json.id}/approve`);
    expect(approved.json.status).toBe('executing');
    await t.core.actions.idle();
    const done = (await t.req('GET', `/v1/actions/${req.json.id}`)).json;
    expect(done.status).toBe('executed');
    expect(done.result.created).toEqual({ campaign: '900', adset: '901', video: '902', creative: '903', ad: '904' });

    const byPath = Object.fromEntries(g.posts.map((p) => [p.path, p.body]));
    expect(byPath['act_123/campaigns']).toMatchObject({ objective: 'OUTCOME_APP_PROMOTION', status: 'PAUSED', daily_budget: '5000' });
    expect(JSON.parse(byPath['act_123/adsets']!.promoted_object!)).toEqual({ application_id: '777', object_store_url: 'https://apps.apple.com/app/id1234567890' });
    expect(JSON.parse(byPath['act_123/adsets']!.targeting!)).toEqual({ geo_locations: { countries: ['TR', 'DE'] }, user_os: ['iOS'], age_min: 18 });
    expect(byPath['act_123/advideos']!.file_url).toMatch(/^https:\/\/orbitry\.test\/media\/ast_/);
    const story = JSON.parse(byPath['act_123/adcreatives']!.object_story_spec!);
    expect(story).toMatchObject({ page_id: '555', video_data: { video_id: '902', image_url: 'https://fb.test/thumb.jpg', call_to_action: { type: 'INSTALL_MOBILE_APP' } } });
    expect(byPath['act_123/ads']).toMatchObject({ adset_id: '901', status: 'PAUSED' });

    const campaigns = (await t.req('GET', '/v1/campaigns')).json.data;
    expect(campaigns[0]).toMatchObject({ name: 'TR launch', status: 'paused', dailyBudget: 55 });
  });
});
