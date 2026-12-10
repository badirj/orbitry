import { ConnectorError, defineConnector, type ActionContext } from '@orbitry/connector-sdk';
import { z } from 'zod';

const API = 'https://open.tiktokapis.com/v2';

const credentialsSchema = z.object({
  clientKey: z.string().min(5).describe('Client key of your TikTok developer app (Content Posting API product)'),
  clientSecret: z.string().min(5),
  refreshToken: z.string().min(10).describe('Refresh token of the creator (scope video.upload, plus video.publish for direct posts and video.list for post stats)'),
});

const configSchema = z.object({
  mode: z
    .enum(['inbox', 'direct'])
    .default('inbox')
    .describe('inbox: video lands in the creator\'s TikTok inbox to finish and post (recommended). direct: post right away (needs an audited app; unaudited apps can only post privately)'),
  privacyLevel: z.enum(['SELF_ONLY', 'MUTUAL_FOLLOW_FRIENDS', 'FOLLOWER_OF_CREATOR', 'PUBLIC_TO_EVERYONE']).default('SELF_ONLY'),
});

const optionsSchema = z.object({
  disableComment: z.boolean().default(false),
  disableDuet: z.boolean().default(false),
  disableStitch: z.boolean().default(false),
});

type C = z.infer<typeof credentialsSchema>;
type K = z.infer<typeof configSchema>;
interface Envelope<T> {
  data: T;
  error: { code: string; message: string; log_id?: string };
}

/** TikTok rotates refresh tokens: persist the new one when it changes. */
async function accessToken(ctx: ActionContext<C, K>) {
  const res = await ctx.fetch(`${API}/oauth/token/`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_key: ctx.credentials.clientKey,
      client_secret: ctx.credentials.clientSecret,
      grant_type: 'refresh_token',
      refresh_token: ctx.credentials.refreshToken,
    }),
    signal: ctx.signal,
  });
  const body = (await res.json().catch(() => null)) as { access_token?: string; refresh_token?: string; error?: string; error_description?: string } | null;
  if (!res.ok || !body?.access_token) {
    throw new ConnectorError(`TikTok OAuth: ${body?.error_description ?? body?.error ?? `HTTP ${res.status}`}`, 401);
  }
  if (body.refresh_token && body.refresh_token !== ctx.credentials.refreshToken) {
    await ctx.saveCredentials?.({ refreshToken: body.refresh_token });
    ctx.credentials.refreshToken = body.refresh_token;
  }
  return body.access_token;
}

async function call<T>(ctx: ActionContext<C, K>, token: string, path: string, payload: unknown): Promise<T> {
  const res = await ctx.fetch(`${API}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json; charset=UTF-8' },
    body: JSON.stringify(payload),
    signal: ctx.signal,
  });
  const body = (await res.json().catch(() => null)) as Envelope<T> | null;
  if (!res.ok || !body || body.error?.code !== 'ok') {
    const code = body?.error?.code ?? `HTTP ${res.status}`;
    const hint =
      code === 'unaudited_client_can_only_post_to_private_accounts'
        ? ' (set privacy to SELF_ONLY or use inbox mode until your app passes TikTok\'s audit)'
        : code === 'spam_risk_too_many_pending_share'
          ? ' (the creator has too many unfinished inbox uploads)'
          : '';
    throw new ConnectorError(`TikTok: ${code}: ${body?.error?.message ?? ''}${hint}`, res.ok ? 400 : res.status);
  }
  return body.data;
}

const MB = 1024 * 1024;
/** TikTok chunk rules: 5-64 MB chunks, last chunk takes the remainder (up to 128 MB); small files go in one chunk. */
export function chunkPlan(size: number) {
  if (size <= 64 * MB) return { chunkSize: size, count: 1 };
  const chunkSize = 10 * MB;
  return { chunkSize, count: Math.floor(size / chunkSize) };
}

export const tiktokContent = defineConnector({
  id: 'tiktok-content',
  category: 'publishing',
  name: 'TikTok (posting)',
  description: 'Send videos to a creator\'s TikTok inbox as drafts, or post directly with an audited app.',
  docsUrl: 'https://developers.tiktok.com/doc/content-posting-api-get-started',
  capabilities: ['publish:content', 'read:insights'],
  scope: 'workspace',
  credentialsSchema,
  configSchema,

  async testConnection(ctx) {
    await accessToken(ctx as unknown as ActionContext<C, K>);
  },

  publisher: {
    media: ['video'],
    optionsSchema,
    async publish(ctx, input) {
      if (!input.asset || input.asset.kind !== 'video') throw new ConnectorError('TikTok needs a video', 400);
      const o = optionsSchema.parse(input.options);
      const token = await accessToken(ctx);
      const { chunkSize, count } = chunkPlan(input.asset.size);
      const source_info = { source: 'FILE_UPLOAD', video_size: input.asset.size, chunk_size: chunkSize, total_chunk_count: count };
      const init =
        ctx.config.mode === 'inbox'
          ? await call<{ publish_id: string; upload_url: string }>(ctx, token, '/post/publish/inbox/video/init/', { source_info })
          : await call<{ publish_id: string; upload_url: string }>(ctx, token, '/post/publish/video/init/', {
              post_info: {
                title: input.caption.slice(0, 2200),
                privacy_level: ctx.config.privacyLevel,
                disable_comment: o.disableComment,
                disable_duet: o.disableDuet,
                disable_stitch: o.disableStitch,
              },
              source_info,
            });

      const bytes = await input.asset.read();
      for (let i = 0; i < count; i++) {
        const start = i * chunkSize;
        const end = i === count - 1 ? bytes.length : start + chunkSize;
        const res = await ctx.fetch(init.upload_url, {
          method: 'PUT',
          headers: {
            'content-type': input.asset.mimeType,
            'content-length': String(end - start),
            'content-range': `bytes ${start}-${end - 1}/${bytes.length}`,
          },
          body: bytes.subarray(start, end),
          signal: ctx.signal,
        });
        if (!res.ok) throw new ConnectorError(`TikTok upload failed on chunk ${i + 1}/${count} (HTTP ${res.status})`, res.status);
      }
      return { status: 'processing', externalId: init.publish_id };
    },

    async checkStatus(ctx, publishId) {
      const token = await accessToken(ctx);
      const s = await call<{ status: string; fail_reason?: string; publicaly_available_post_id?: (string | number)[] }>(
        ctx,
        token,
        '/post/publish/status/fetch/',
        { publish_id: publishId },
      );
      if (s.status === 'FAILED') return { status: 'failed', externalId: publishId, error: `TikTok: ${s.fail_reason ?? 'failed'}` };
      if (s.status === 'SEND_TO_USER_INBOX') return { status: 'draft', externalId: publishId };
      if (s.status === 'PUBLISH_COMPLETE') {
        const postId = s.publicaly_available_post_id?.[0];
        return { status: 'published', externalId: postId ? String(postId) : publishId, url: null };
      }
      return { status: 'processing', externalId: publishId };
    },

    /** Display API video.query: 20 ids per call; needs the video.list scope. Inbox drafts have no public id yet. */
    async insights(ctx, ids) {
      const token = await accessToken(ctx);
      const out = [];
      const numeric = ids.filter((id) => /^\d+$/.test(id));
      for (let i = 0; i < numeric.length; i += 20) {
        const res = await call<{ videos?: { id: string; view_count?: number; like_count?: number; comment_count?: number; share_count?: number }[] }>(
          ctx,
          token,
          '/video/query/?fields=id,view_count,like_count,comment_count,share_count',
          { filters: { video_ids: numeric.slice(i, i + 20) } },
        );
        for (const v of res.videos ?? []) {
          out.push({ externalId: String(v.id), views: v.view_count ?? null, likes: v.like_count ?? null, comments: v.comment_count ?? null, shares: v.share_count ?? null });
        }
      }
      return out;
    },
  },
});

export default tiktokContent;
