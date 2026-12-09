import { tables } from '@orbitry/db';
import type { VideoRenderer } from '@orbitry/core';
import { afterEach, describe, expect, it } from 'vitest';
import { parseProps, templateInfo } from '../packages/video/src/templates';
import { setup } from './helpers';

let t: Awaited<ReturnType<typeof setup>>;
afterEach(async () => t?.close());

const owner = () => t.req('POST', '/v1/auth/signup', { email: 'owner@studio.dev', password: '12345678' });

describe('Phase 3 QA: outbound requests', () => {
  it('connectors cannot reach private hosts (self-hosted PostHog pointed at metadata IP)', async () => {
    const seen: string[] = [];
    t = await setup({ fetch: (async (u: string) => (seen.push(String(u)), Response.json({ id: 42, name: 'p' }))) as typeof fetch });
    await owner();
    const app = await t.req('POST', '/v1/apps', { name: 'Habits' });
    const res = await t.req('POST', '/v1/connections', {
      provider: 'posthog',
      appId: app.json.id,
      credentials: { personalApiKey: 'phx_1234567890abcdef' },
      config: { host: 'http://169.254.169.254', projectId: '42' },
    });
    let message = JSON.stringify(res.json);
    if (res.status === 201) message += JSON.stringify((await t.req('POST', `/v1/connections/${res.json.id}/sync`)).json);
    expect(seen.filter((u) => u.includes('169.254'))).toEqual([]);
    expect(message).toMatch(/Blocked request to a private/);
  });

  it('video URL props must be library assets or public http(s)', async () => {
    const renderer: VideoRenderer = {
      engine: 'fake',
      templates: templateInfo,
      validate: (tpl, p) => parseProps(tpl, p) as Record<string, unknown>,
      render: async () => ({ bytes: new Uint8Array(10), mimeType: 'video/mp4', width: 1, height: 1, durationSeconds: 1 }),
    };
    t = await setup({ videoRenderer: renderer });
    await owner();
    const base = { template: 'review-quote', props: { appName: 'Habits', quote: 'Great' } };
    for (const iconUrl of ['file:///etc/passwd', 'http://127.0.0.1:4000/secret', 'http://10.0.0.5/x.png']) {
      const res = await t.req('POST', '/v1/video/renders', { ...base, props: { ...base.props, iconUrl } });
      expect(res.status, iconUrl).toBe(400);
    }
    expect((await t.req('POST', '/v1/video/renders', { ...base, props: { ...base.props, iconUrl: 'https://cdn.example.com/icon.png' } })).status).toBe(202);
    await t.core.videos.idle();
  });
});

describe('Phase 3 QA: attribution abuse', () => {
  async function appWithLink() {
    t = await setup();
    await owner();
    const app = await t.req('POST', '/v1/apps', { name: 'Habits', androidPackage: 'com.example.habits', iosAppStoreId: '525463029' });
    const key = (await t.req('GET', `/v1/apps/${app.json.id}/sdk`)).json.ingestKey as string;
    await t.req('POST', '/v1/links', { appId: app.json.id, name: 'Bio', source: 'tiktok_bio', slug: 'habits-bio' });
    return { appId: app.json.id as string, key };
  }
  const install = async (body: object) =>
    (await (await t.app.request('/sdk/v1/install', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json()) as any;

  it('a click id attributes exactly one install, even when replayed', async () => {
    const { key } = await appWithLink();
    const loc = (await t.app.request('/l/habits-bio', { headers: { 'user-agent': 'Android 15' } })).headers.get('location')!;
    const referrer = new URL(loc).searchParams.get('referrer')!;
    const results = await Promise.all(['dev-aaaa-0001', 'dev-aaaa-0002', 'dev-aaaa-0003'].map((deviceId) => install({ ingestKey: key, platform: 'android', deviceId, installReferrer: referrer })));
    expect(results.filter((r) => r.matchType === 'link_click')).toHaveLength(1);
    // The replays still carry the UTM source, so they are referrer matches, not exact ones.
    expect(results.filter((r) => r.matchType === 'play_referrer')).toHaveLength(2);
  });

  it('SKAN postbacks for an App Store id claimed twice go unassigned', async () => {
    await appWithLink();
    const db = t.core.ctx.db;
    await db.insert(tables.workspaces).values({ id: 'ws_other', name: 'Squatter' });
    await db.insert(tables.apps).values({ id: 'app_other', workspaceId: 'ws_other', name: 'Not theirs', iosAppStoreId: '525463029' });
    const postback = {
      version: '4.0',
      'ad-network-id': 'com.example',
      'source-identifier': '5239',
      'app-id': 525463029,
      'transaction-id': '6aafb7a5-0170-41b5-bbe4-fe71dedf1e30',
      redownload: false,
      'source-domain': 'example.com',
      'fidelity-type': 1,
      'did-win': true,
      'conversion-value': 63,
      'postback-sequence-index': 0,
      'attribution-signature': 'MEUCIGRmSMrqedNu6uaHyhVcifs118R5z/AB6cvRaKrRRHWRAiEAv96ne3dKQ5kJpbsfk4eYiePmrZUU6sQmo+7zfP/1Bxo=',
    };
    expect(await t.core.attribution.recordSkanPostback(postback)).toEqual({ stored: true, verified: true, counted: false });
    const [row] = await db.select().from(tables.skanPostbacks);
    expect(row!.workspaceId).toBeNull();
  });

  it('rejects unknown ingest keys and malformed installs', async () => {
    const { key } = await appWithLink();
    const res = await t.app.request('/sdk/v1/install', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ingestKey: key, platform: 'ios', deviceId: 'x' }) });
    expect(res.status).toBe(400);
    const viewerKey = (await t.req('POST', '/v1/api-keys', { name: 'ro', scopes: ['apps:read'] })).json.key;
    expect((await t.req('POST', '/v1/links', { appId: 'x', name: 'n', source: 's' }, { authorization: `Bearer ${viewerKey}` })).status).toBe(403);
  });
});
