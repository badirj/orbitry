import { silentLogger } from '@orbitry/connector-sdk';
import { describe, expect, it } from 'vitest';
import { postiz } from './index';

describe('postiz', () => {
  it('uploads media and creates a post with the channel __type', async () => {
    const calls: { url: string; method: string; auth: string | null; body: unknown }[] = [];
    const f = (async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, method: init?.method ?? 'GET', auth: new Headers(init?.headers).get('authorization'), body: init?.body });
      if (url.endsWith('/integrations')) return Response.json([{ id: 'int_1', name: 'Habits on X', identifier: 'x', disabled: false }]);
      if (url.endsWith('/upload')) return Response.json({ id: 'up1', path: 'https://uploads.postiz.com/a.mp4', status: 'ready' });
      if (url.endsWith('/posts')) return Response.json([{ postId: 'post-123', integration: 'int_1' }]);
      return new Response('?', { status: 500 });
    }) as typeof fetch;
    const config = postiz.configSchema.parse({ integrationId: 'int_1', settings: { who_can_reply_post: 'everyone' } });
    const ctx = { credentials: { apiKey: 'pz-key-123456' }, config, fetch: f, logger: silentLogger };
    const bytes = new Uint8Array([1, 2, 3]);
    const res = await postiz.publisher!.publish(ctx, {
      caption: 'Hello',
      options: {},
      asset: { name: 'a.mp4', mimeType: 'video/mp4', size: 3, kind: 'video', url: 'https://x', read: async () => bytes },
    });
    expect(res).toEqual({ status: 'queued', externalId: 'post-123' });
    expect(calls.every((c) => c.auth === 'pz-key-123456')).toBe(true);
    expect(calls[1]!.body).toBeInstanceOf(FormData);
    const body = JSON.parse(String(calls[2]!.body));
    expect(body).toMatchObject({
      type: 'now',
      shortLink: false,
      posts: [{ integration: { id: 'int_1' }, value: [{ content: 'Hello', image: [{ id: 'up1', path: 'https://uploads.postiz.com/a.mp4' }] }], settings: { __type: 'x', who_can_reply_post: 'everyone' } }],
    });
  });

  it('explains a wrong channel id', async () => {
    const f = (async () => Response.json([{ id: 'int_9', name: 'LinkedIn', identifier: 'linkedin', disabled: false }])) as unknown as typeof fetch;
    const config = postiz.configSchema.parse({ integrationId: 'int_1' });
    await expect(postiz.testConnection!({ credentials: { apiKey: 'pz-key-123456' }, config, fetch: f, logger: silentLogger })).rejects.toThrow(/int_9 \(linkedin/);
  });
});
