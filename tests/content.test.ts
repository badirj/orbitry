import { afterEach, describe, expect, it } from 'vitest';
import { chunkPlan } from '../packages/connectors/tiktok-content/src/index';
import { videoTitle } from '../packages/connectors/youtube/src/index';
import { sniffMime } from '../packages/core/src/services/content';
import { setup } from './helpers';

let t: Awaited<ReturnType<typeof setup>>;
afterEach(async () => t?.close());

/** Minimal MP4 header (ftyp box) followed by filler. */
const mp4 = new Uint8Array([0, 0, 0, 0x18, ...Buffer.from('ftypisom'), ...new Array(2000).fill(7)]);

function fakePlatforms() {
  const calls: { method: string; url: string; body?: string; headers: Record<string, string> }[] = [];
  let tiktokStatus = 'PROCESSING_UPLOAD';
  let igFetchedMedia: string | null = null;
  const f = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    const body = typeof init?.body === 'string' ? init.body : init?.body instanceof URLSearchParams ? init.body.toString() : undefined;
    calls.push({ method: init?.method ?? 'GET', url: url.toString(), body, headers });
    // YouTube
    if (url.hostname === 'oauth2.googleapis.com') return Response.json({ access_token: 'ya29' });
    if (url.pathname === '/upload/youtube/v3/videos') return new Response(null, { status: 200, headers: { location: 'https://upload.youtube.test/session/1' } });
    if (url.hostname === 'upload.youtube.test') return Response.json({ id: 'vid123' });
    // Instagram
    if (url.hostname === 'graph.facebook.com') {
      const path = url.pathname.replace(/^\/v\d+\.\d+\//, '');
      if (path === '1789/media') {
        igFetchedMedia = new URLSearchParams(body).get('video_url');
        return Response.json({ id: 'c1' });
      }
      if (path === 'c1') return Response.json({ status_code: 'FINISHED' });
      if (path === '1789/media_publish') return Response.json({ id: 'm1' });
      if (path === 'm1') return Response.json({ permalink: 'https://instagram.com/reel/abc' });
      if (path === '1789') return Response.json({ id: '1789', username: 'habits' });
    }
    // TikTok
    if (url.hostname === 'open.tiktokapis.com') {
      if (url.pathname === '/v2/oauth/token/') return Response.json({ access_token: 'act', refresh_token: 'rft-rotated-0001' });
      if (url.pathname === '/v2/post/publish/inbox/video/init/') {
        return Response.json({ data: { publish_id: 'p_1', upload_url: 'https://upload.tiktok.test/1' }, error: { code: 'ok', message: '' } });
      }
      if (url.pathname === '/v2/post/publish/status/fetch/') return Response.json({ data: { status: tiktokStatus }, error: { code: 'ok', message: '' } });
    }
    if (url.hostname === 'upload.tiktok.test') return new Response(null, { status: 201 });
    return new Response(`unexpected ${url}`, { status: 500 });
  }) as typeof fetch;
  return { f, calls, setTiktok: (s: string) => (tiktokStatus = s), igMedia: () => igFetchedMedia };
}

async function upload(bytes: Uint8Array, name: string, headers: Record<string, string> = {}) {
  const form = new FormData();
  form.append('file', new Blob([bytes]), name);
  const res = await t.app.request('/v1/assets', { method: 'POST', body: form, headers: { 'x-orbitry-client': 'test', ...headers } });
  return { status: res.status, json: (await res.json()) as any };
}

describe('content helpers', () => {
  it('sniffs types, plans TikTok chunks and trims YouTube titles', () => {
    expect(sniffMime(mp4)).toBe('video/mp4');
    expect(sniffMime(new Uint8Array([0xff, 0xd8, 0xff, 0]))).toBe('image/jpeg');
    expect(sniffMime(new TextEncoder().encode('<html>'))).toBeNull();
    expect(chunkPlan(30 * 1024 * 1024)).toEqual({ chunkSize: 30 * 1024 * 1024, count: 1 });
    expect(chunkPlan(105 * 1024 * 1024)).toEqual({ chunkSize: 10 * 1024 * 1024, count: 10 });
    expect(videoTitle(null, 'First line <b>\nsecond')).toBe('First line b');
    expect(videoTitle('x'.repeat(150), '')).toHaveLength(100);
  });
});

describe('content studio', () => {
  it('uploads, drafts, approves and publishes to YouTube, Instagram and TikTok', async () => {
    const g = fakePlatforms();
    t = await setup({ fetch: g.f });
    // Patch cookie for multipart uploads made outside t.req.
    await t.req('POST', '/v1/auth/signup', { email: 'owner@studio.dev', password: '12345678' });
    const login = await t.app.request('/v1/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-orbitry-client': 'test' },
      body: JSON.stringify({ email: 'owner@studio.dev', password: '12345678' }),
    });
    const cookie = login.headers.get('set-cookie')!.split(';')[0]!;

    const yt = await t.req('POST', '/v1/connections', {
      provider: 'youtube',
      credentials: { clientId: 'client-id-123', clientSecret: 'secret', refreshToken: '1//refresh-token' },
      test: false,
    });
    const ig = await t.req('POST', '/v1/connections', { provider: 'instagram', credentials: { accessToken: 'EAAG-ig-token-0123456789' }, config: { igUserId: '1789' } });
    expect(ig.status).toBe(201);
    const tt = await t.req('POST', '/v1/connections', {
      provider: 'tiktok-content',
      credentials: { clientKey: 'awkey123', clientSecret: 'secret', refreshToken: 'rft-original-0001' },
      test: false,
    });

    expect((await upload(new TextEncoder().encode('<script>'), 'x.html', { cookie })).status).toBe(400);
    const asset = await upload(mp4, 'launch.mp4', { cookie });
    expect(asset.status).toBe(201);
    expect(asset.json).toMatchObject({ kind: 'video', mimeType: 'video/mp4', size: mp4.length });

    // Instagram cannot take a text-only post.
    expect((await t.req('POST', '/v1/posts', { caption: 'hi', targets: [{ connectionId: ig.json.id }] })).status).toBe(400);

    const key = (await t.req('POST', '/v1/api-keys', { name: 'content agent', scopes: ['content:read', 'content:write'] })).json.key;
    const asAgent = (m: string, p: string, b?: unknown) => t.req(m, p, b, { authorization: `Bearer ${key}` });
    const post = await asAgent('POST', '/v1/posts', {
      assetId: asset.json.id,
      title: 'Habits 2.0 is out',
      caption: 'Streaks, widgets and more #habits',
      targets: [{ connectionId: yt.json.id, options: { privacy: 'unlisted' } }, { connectionId: ig.json.id }, { connectionId: tt.json.id }],
    });
    expect(post.status).toBe(201);
    const req = await asAgent('POST', `/v1/posts/${post.json.id}/publish`, { reason: 'launch' });
    expect(req.json.status).toBe('pending');
    expect(g.calls.some((c) => c.url.includes('upload'))).toBe(false);

    const approved = await t.req('POST', `/v1/actions/${req.json.id}/approve`);
    expect(approved.json.status).toBe('executed');
    await t.core.content.idle();

    let got = (await t.req('GET', `/v1/posts/${post.json.id}`)).json;
    const byProvider = Object.fromEntries(got.targets.map((x: any) => [x.provider, x]));
    expect(byProvider.youtube).toMatchObject({ status: 'published', externalId: 'vid123', url: 'https://youtu.be/vid123' });
    expect(byProvider.instagram).toMatchObject({ status: 'published', url: 'https://instagram.com/reel/abc' });
    expect(byProvider['tiktok-content']).toMatchObject({ status: 'processing', externalId: 'p_1' });
    expect(got.status).toBe('publishing');

    // YouTube got metadata in the resumable init and the bytes in the PUT.
    const init = g.calls.find((c) => c.url.includes('/upload/youtube/v3/videos'))!;
    expect(JSON.parse(init.body!)).toMatchObject({ snippet: { title: 'Habits 2.0 is out' }, status: { privacyStatus: 'unlisted' } });
    expect(init.headers['x-upload-content-length']).toBe(String(mp4.length));

    // Instagram pulled the media from a signed public URL, which serves the file once and expires.
    const mediaUrl = new URL(g.igMedia()!);
    expect(mediaUrl.origin).toBe('https://orbitry.test');
    const served = await t.app.request(mediaUrl.pathname + mediaUrl.search);
    expect(served.status).toBe(200);
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(mp4);
    expect((await t.app.request(mediaUrl.pathname + mediaUrl.search.replace(/sig=[^&]+/, 'sig=forged'))).status).toBe(404);

    // TikTok upload: one chunk with a content-range; rotated refresh token was saved.
    const put = g.calls.find((c) => c.url === 'https://upload.tiktok.test/1')!;
    expect(put.headers['content-range']).toBe(`bytes 0-${mp4.length - 1}/${mp4.length}`);
    g.setTiktok('SEND_TO_USER_INBOX');
    await t.core.content.runDue();
    const lastToken = g.calls.filter((c) => c.url.endsWith('/oauth/token/')).at(-1)!;
    expect(new URLSearchParams(lastToken.body).get('refresh_token')).toBe('rft-rotated-0001');

    got = (await t.req('GET', `/v1/posts/${post.json.id}`)).json;
    expect(got.targets.find((x: any) => x.provider === 'tiktok-content').status).toBe('draft');
    expect(got.status).toBe('published');
    expect((await asAgent('DELETE', `/v1/assets/${asset.json.id}`)).status).toBe(409);
  });

  it('schedules for later and publishes when due', async () => {
    const g = fakePlatforms();
    t = await setup({ fetch: g.f });
    await t.req('POST', '/v1/auth/signup', { email: 'owner@studio.dev', password: '12345678' });
    const ig = await t.req('POST', '/v1/connections', { provider: 'instagram', credentials: { accessToken: 'EAAG-ig-token-0123456789' }, config: { igUserId: '1789' } });
    const login = await t.app.request('/v1/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-orbitry-client': 'test' },
      body: JSON.stringify({ email: 'owner@studio.dev', password: '12345678' }),
    });
    const asset = await upload(mp4, 'a.mp4', { cookie: login.headers.get('set-cookie')!.split(';')[0]! });
    const post = await t.req('POST', '/v1/posts', { assetId: asset.json.id, caption: 'Soon', targets: [{ connectionId: ig.json.id }] });
    const at = new Date(Date.now() + 3600_000).toISOString();
    const res = await t.req('POST', `/v1/posts/${post.json.id}/publish`, { scheduledAt: at });
    expect(res.json.status).toBe('executed');
    expect((await t.req('GET', `/v1/posts/${post.json.id}`)).json.status).toBe('scheduled');
    expect((await t.core.content.runDue()).published).toBe(0);
    expect((await t.core.content.runDue(new Date(Date.now() + 2 * 3600_000))).published).toBe(1);
    expect((await t.req('GET', `/v1/posts/${post.json.id}`)).json.status).toBe('published');
  });
});
