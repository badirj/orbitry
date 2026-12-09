import { ConnectorError, defineConnector, readError, type ActionContext } from '@orbitry/connector-sdk';
import { z } from 'zod';

const credentialsSchema = z.object({
  clientId: z.string().min(10).describe('OAuth client id (Google Cloud project with YouTube Data API v3 enabled)'),
  clientSecret: z.string().min(5),
  refreshToken: z.string().min(10).describe('Refresh token for the channel owner, scope https://www.googleapis.com/auth/youtube.upload'),
});

const configSchema = z.object({
  defaultPrivacy: z.enum(['private', 'unlisted', 'public']).default('private'),
  categoryId: z.string().regex(/^\d+$/).default('22').describe('YouTube category id (22 = People & Blogs, 28 = Science & Technology)'),
  madeForKids: z.boolean().default(false),
});

const optionsSchema = z.object({
  privacy: z.enum(['private', 'unlisted', 'public']).optional(),
  tags: z.array(z.string()).max(30).optional(),
  /** ISO time: uploads as private and YouTube publishes it at this time. */
  publishAt: z.iso.datetime({ offset: true }).optional(),
});

type C = z.infer<typeof credentialsSchema>;

async function accessToken(f: typeof fetch, c: C, signal?: AbortSignal) {
  const res = await f('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, refresh_token: c.refreshToken, grant_type: 'refresh_token' }),
    signal,
  });
  if (!res.ok) throw await readError(res, 'Google OAuth');
  return ((await res.json()) as { access_token: string }).access_token;
}

/** YouTube titles: 1-100 chars, no angle brackets. */
export function videoTitle(title: string | null | undefined, caption: string) {
  const t = (title || caption.split('\n')[0] || 'Untitled').replace(/[<>]/g, '').trim();
  return t.length > 100 ? `${t.slice(0, 99)}…` : t || 'Untitled';
}

export const youtube = defineConnector({
  id: 'youtube',
  category: 'publishing',
  name: 'YouTube',
  description: 'Upload videos and Shorts (vertical, up to 3 minutes) to a YouTube channel.',
  docsUrl: 'https://developers.google.com/youtube/v3/guides/uploading_a_video',
  capabilities: ['publish:content'],
  scope: 'workspace',
  credentialsSchema,
  configSchema,

  async testConnection({ credentials, fetch: f, signal }) {
    const token = await accessToken(f, credentials, signal);
    const res = await f('https://www.googleapis.com/youtube/v3/channels?part=id&mine=true', { headers: { Authorization: `Bearer ${token}` }, signal });
    // youtube.upload alone cannot read channels (403): the token itself is valid, which is what we check.
    if (!res.ok && res.status !== 403) throw await readError(res, 'YouTube');
  },

  publisher: {
    media: ['video'],
    optionsSchema,
    async publish(ctx: ActionContext<C, z.infer<typeof configSchema>>, input) {
      const { credentials, config, fetch: f, signal } = ctx;
      if (!input.asset || input.asset.kind !== 'video') throw new ConnectorError('YouTube needs a video', 400);
      const o = optionsSchema.parse(input.options);
      const token = await accessToken(f, credentials, signal);
      const meta = {
        snippet: { title: videoTitle(input.title, input.caption), description: input.caption.slice(0, 5000), tags: o.tags, categoryId: config.categoryId },
        status: {
          privacyStatus: o.publishAt ? 'private' : (o.privacy ?? config.defaultPrivacy),
          publishAt: o.publishAt,
          selfDeclaredMadeForKids: config.madeForKids,
        },
      };
      const init = await f('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'content-type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Length': String(input.asset.size),
          'X-Upload-Content-Type': input.asset.mimeType,
        },
        body: JSON.stringify(meta),
        signal,
      });
      if (!init.ok) throw await readError(init, 'YouTube upload init');
      const location = init.headers.get('location');
      if (!location) throw new ConnectorError('YouTube did not return an upload URL', 502);
      const bytes = await input.asset.read();
      const put = await f(location, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'content-type': input.asset.mimeType, 'content-length': String(bytes.length) },
        body: bytes,
        signal,
      });
      if (!put.ok) throw await readError(put, 'YouTube upload');
      const video = (await put.json()) as { id: string; status?: { uploadStatus?: string } };
      return { status: 'published', externalId: video.id, url: `https://youtu.be/${video.id}` };
    },
  },
});

export default youtube;
