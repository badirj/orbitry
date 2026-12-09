import type { VideoRenderer } from '@orbitry/core';
import { afterEach, describe, expect, it } from 'vitest';
import { parseProps, templateInfo } from '../packages/video/src/templates';
import { setup } from './helpers';

let t: Awaited<ReturnType<typeof setup>>;
afterEach(async () => t?.close());

const mp4 = new Uint8Array([0, 0, 0, 0x18, ...Buffer.from('ftypisom'), ...new Array(100).fill(3)]);

/** Real template metadata and validation, fake rendering. */
function fakeRenderer(fail?: string) {
  const calls: { template: string; props: any }[] = [];
  const r: VideoRenderer = {
    engine: 'fake',
    templates: templateInfo,
    validate: (tpl, props) => parseProps(tpl, props) as Record<string, unknown>,
    async render(template, props, onProgress) {
      calls.push({ template, props });
      onProgress?.(0.5);
      if (fail && (props as any).hook === fail) throw new Error('chrome crashed');
      return { bytes: mp4, mimeType: 'video/mp4', width: 1080, height: 1920, durationSeconds: 12 };
    },
  };
  return { r, calls };
}

async function owner() {
  await t.req('POST', '/v1/auth/signup', { email: 'owner@studio.dev', password: '12345678' });
}

describe('template props', () => {
  it('validates and fills defaults', () => {
    const p = parseProps('app-promo', { appName: 'Habits', hook: 'Stop breaking streaks', features: ['Widgets'] });
    expect(p).toMatchObject({ cta: 'Download free', format: 'vertical', durationSeconds: 12, colors: { accent: '#6366F1' } });
    expect(() => parseProps('app-promo', { appName: 'Habits', hook: 'x', features: [] })).toThrow();
    expect(() => parseProps('nope', {})).toThrow(/Unknown template/);
    expect(templateInfo().map((x) => x.id)).toEqual(['app-promo', 'review-quote']);
  });
});

describe('video renders', () => {
  it('says rendering is off when no engine is configured', async () => {
    t = await setup();
    await owner();
    expect((await t.req('GET', '/v1/video/templates')).json.data).toEqual([]);
    const res = await t.req('POST', '/v1/video/renders', { template: 'app-promo', props: {} });
    expect(res.status).toBe(400);
    expect(res.json.error.message).toMatch(/not enabled/);
  });

  it('renders variants in the background into the asset library', async () => {
    const fake = fakeRenderer('Boom');
    t = await setup({ videoRenderer: fake.r });
    await owner();
    const form = new FormData();
    form.append('file', new Blob([mp4]), 'screen.mp4');
    const key = (await t.req('POST', '/v1/api-keys', { name: 'agent', scopes: ['content:read', 'content:write'] })).json.key;
    const auth = { authorization: `Bearer ${key}` };
    const screen = (await (await t.app.request('/v1/assets', { method: 'POST', body: form, headers: auth })).json()) as { id: string };

    expect((await t.req('POST', '/v1/video/renders', { template: 'app-promo', props: { appName: 'H' }, assets: { iconUrl: screen.id } }, auth)).status).toBe(400);
    expect((await t.req('POST', '/v1/video/renders', { template: 'app-promo', props: { appName: 'H', features: ['a'] } }, auth)).status).toBe(400);

    const res = await t.req(
      'POST',
      '/v1/video/renders',
      {
        template: 'app-promo',
        props: { appName: 'Habits', features: ['Daily reminders', 'Widgets'] },
        assets: { mediaUrl: screen.id },
        variants: [{ hook: 'Stop breaking streaks' }, { hook: 'Your streak, your rules' }, { hook: 'Boom' }],
      },
      auth,
    );
    expect(res.status).toBe(202);
    expect(res.json.data).toHaveLength(3);
    await t.core.videos.idle();

    expect(fake.calls.map((c) => c.props.hook)).toEqual(['Stop breaking streaks', 'Your streak, your rules', 'Boom']);
    expect(fake.calls[0]!.props).toMatchObject({ mediaKind: 'video', mediaUrl: expect.stringMatching(/^https:\/\/orbitry\.test\/media\/ast_/) });
    const renders = (await t.req('GET', '/v1/video/renders', undefined, auth)).json.data;
    expect(renders.map((r: any) => r.status).sort()).toEqual(['done', 'done', 'failed']);
    expect(renders.find((r: any) => r.status === 'failed').error).toBe('chrome crashed');
    const assets = (await t.req('GET', '/v1/assets', undefined, auth)).json.data;
    expect(assets).toHaveLength(3);
    expect(renders.filter((r: any) => r.assetId).every((r: any) => assets.some((a: any) => a.id === r.assetId))).toBe(true);
  });
});

describe.runIf(process.env.ORBITRY_TEST_RENDER === '1')('real Remotion render', () => {
  it('renders review-quote to an MP4', async () => {
    const { createRemotionRenderer } = await import('@orbitry/video');
    const out = await createRemotionRenderer().render('review-quote', { appName: 'Habits', quote: 'Great', format: 'square', durationSeconds: 4 });
    expect(out.bytes.length).toBeGreaterThan(10_000);
    expect(Buffer.from(out.bytes.slice(4, 8)).toString()).toBe('ftyp');
  }, 180_000);
});
