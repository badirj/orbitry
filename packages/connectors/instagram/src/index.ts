import { ConnectorError, defineConnector, type ActionContext } from '@orbitry/connector-sdk';
import { z } from 'zod';

const credentialsSchema = z.object({
  accessToken: z
    .string()
    .min(20)
    .describe('Long-lived user or system-user token with instagram_basic and instagram_content_publish; add instagram_manage_insights and instagram_manage_comments for stats and the inbox (Facebook Login for Business)'),
});

const configSchema = z.object({
  igUserId: z.string().regex(/^\d+$/).describe('Instagram professional account id (the IG user id linked to your Facebook Page)'),
  apiVersion: z.string().regex(/^v\d+\.\d+$/).default('v26.0'),
});

const optionsSchema = z.object({
  /** Reels also appear in the main feed grid. */
  shareToFeed: z.boolean().default(true),
});

type C = z.infer<typeof credentialsSchema>;
type K = z.infer<typeof configSchema>;

async function graph<T>(ctx: ActionContext<C, K>, method: 'GET' | 'POST', path: string, params: Record<string, string> = {}): Promise<T> {
  const url = new URL(`https://graph.facebook.com/${ctx.config.apiVersion}/${path}`);
  const init: RequestInit = { method, headers: { Authorization: `Bearer ${ctx.credentials.accessToken}` }, signal: ctx.signal };
  if (method === 'GET') for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  else init.body = new URLSearchParams(params);
  const res = await ctx.fetch(url, init);
  const body = (await res.json().catch(() => null)) as (T & { error?: { message?: string; code?: number; error_user_msg?: string } }) | null;
  if (!res.ok || body?.error) {
    const e = body?.error;
    throw new ConnectorError(`Instagram API: ${e?.error_user_msg ?? e?.message ?? `HTTP ${res.status}`}`, res.status);
  }
  return body as T;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const instagram = defineConnector({
  id: 'instagram',
  category: 'publishing',
  name: 'Instagram',
  description: 'Publish Reels and image posts to an Instagram professional account. Media is pulled by Meta from your Orbitry public URL.',
  docsUrl: 'https://developers.facebook.com/docs/instagram-platform/content-publishing',
  capabilities: ['publish:content', 'read:insights', 'read:comments'],
  scope: 'workspace',
  credentialsSchema,
  configSchema,

  async testConnection(ctx) {
    await graph(ctx as ActionContext<C, K>, 'GET', ctx.config.igUserId, { fields: 'id,username' });
  },

  publisher: {
    media: ['video', 'image'],
    optionsSchema,
    /**
     * Container flow: create a media container from a public URL, wait until Meta has fetched and
     * processed it, then publish. Containers expire after 24h; short videos usually finish in seconds.
     */
    async publish(ctx, input) {
      if (!input.asset) throw new ConnectorError('Instagram posts need a video or an image', 400);
      if (/^https?:\/\/(localhost|127\.|\[::1\])/.test(input.asset.url)) {
        throw new ConnectorError('Instagram must download the media from a public URL. Set ORBITRY_PUBLIC_URL to an address reachable from the internet.', 400);
      }
      const o = optionsSchema.parse(input.options);
      const caption = input.caption.slice(0, 2200);
      const params: Record<string, string> =
        input.asset.kind === 'video'
          ? { media_type: 'REELS', video_url: input.asset.url, caption, share_to_feed: String(o.shareToFeed) }
          : { image_url: input.asset.url, caption };
      const container = await graph<{ id: string }>(ctx, 'POST', `${ctx.config.igUserId}/media`, params);

      for (let i = 0; i < 30; i++) {
        const s = await graph<{ status_code?: string; status?: string }>(ctx, 'GET', container.id, { fields: 'status_code,status' });
        if (s.status_code === 'FINISHED') break;
        if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') throw new ConnectorError(`Instagram could not process the media: ${s.status ?? s.status_code}`, 400);
        if (i === 29) return { status: 'processing', externalId: `container:${container.id}` };
        await sleep(input.asset.kind === 'video' ? 5000 : 1000);
      }
      return publishContainer(ctx, container.id);
    },

    async checkStatus(ctx, externalId) {
      if (!externalId.startsWith('container:')) return { status: 'published', externalId };
      const id = externalId.slice('container:'.length);
      const s = await graph<{ status_code?: string; status?: string }>(ctx, 'GET', id, { fields: 'status_code,status' });
      if (s.status_code === 'FINISHED') return publishContainer(ctx, id);
      if (s.status_code === 'IN_PROGRESS') return { status: 'processing', externalId };
      return { status: 'failed', externalId, error: `Instagram: ${s.status ?? s.status_code}` };
    },

    /** Basic counters always; views/reach/saves/shares when the token has instagram_manage_insights. */
    async insights(ctx, ids) {
      const out = [];
      for (const id of ids.filter((x) => /^\d+$/.test(x))) {
        const base = await graph<{ like_count?: number; comments_count?: number }>(ctx, 'GET', id, { fields: 'like_count,comments_count' });
        const extra: Record<string, number> = {};
        const ins = await graph<{ data?: { name: string; values?: { value: number }[]; total_value?: { value: number } }[] }>(ctx, 'GET', `${id}/insights`, {
          metric: 'views,reach,saved,shares',
        }).catch(() => ({ data: [] }));
        for (const m of ins.data ?? []) extra[m.name] = m.total_value?.value ?? m.values?.[0]?.value ?? 0;
        out.push({
          externalId: id,
          likes: base.like_count ?? null,
          comments: base.comments_count ?? null,
          views: extra.views ?? null,
          reach: extra.reach ?? null,
          saves: extra.saved ?? null,
          shares: extra.shares ?? null,
        });
      }
      return out;
    },

    comments: {
      maxReplyLength: 2200,
      async list(ctx, { postExternalId }) {
        const res = await graph<{ data?: { id: string; text?: string; username?: string; timestamp: string; like_count?: number }[] }>(ctx, 'GET', `${postExternalId}/comments`, {
          fields: 'id,text,username,timestamp,like_count',
          limit: '50',
        });
        return (res.data ?? []).map((c) => ({ externalId: c.id, author: c.username ?? null, text: c.text ?? '', likeCount: c.like_count ?? null, createdAt: c.timestamp }));
      },
      async reply(ctx, { commentId, text }) {
        const res = await graph<{ id: string }>(ctx, 'POST', `${commentId}/replies`, { message: text });
        return { externalId: res.id };
      },
    },
  },
});

async function publishContainer(ctx: ActionContext<C, K>, containerId: string) {
  const media = await graph<{ id: string }>(ctx, 'POST', `${ctx.config.igUserId}/media_publish`, { creation_id: containerId });
  const info = await graph<{ permalink?: string }>(ctx, 'GET', media.id, { fields: 'permalink' }).catch(() => ({ permalink: undefined }));
  return { status: 'published' as const, externalId: media.id, url: info.permalink ?? null };
}

export default instagram;
