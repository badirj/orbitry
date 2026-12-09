import { ConnectorError, defineConnector, readError, type ActionContext } from '@orbitry/connector-sdk';
import { z } from 'zod';

const credentialsSchema = z.object({
  apiKey: z.string().min(8).describe('Postiz API key (Settings > Developers / Public API)'),
});

const configSchema = z.object({
  baseUrl: z
    .url()
    .default('https://api.postiz.com/public/v1')
    .transform((v) => v.replace(/\/+$/, ''))
    .describe('https://api.postiz.com/public/v1 for Postiz Cloud, https://<your-domain>/api/public/v1 when self-hosted'),
  integrationId: z.string().min(3).describe('Postiz channel (integration) id to post to; GET /integrations lists them'),
  mode: z.enum(['now', 'draft']).default('now').describe('now: Postiz publishes right away; draft: saved in Postiz for review'),
  settings: z
    .record(z.string(), z.unknown())
    .default({})
    .describe('Provider settings Postiz requires, e.g. {"post_type":"post"} for Instagram or {"title":"…","type":"public"} for YouTube'),
});

const optionsSchema = z.object({ settings: z.record(z.string(), z.unknown()).default({}) });

type C = z.infer<typeof credentialsSchema>;
type K = z.infer<typeof configSchema>;
interface Integration {
  id: string;
  name: string;
  identifier: string;
  disabled: boolean;
}

async function integration(ctx: Pick<ActionContext<C, K>, 'credentials' | 'config' | 'fetch' | 'signal'>): Promise<Integration> {
  const res = await ctx.fetch(`${ctx.config.baseUrl}/integrations`, { headers: { Authorization: ctx.credentials.apiKey }, signal: ctx.signal });
  if (res.status === 401) throw new ConnectorError('Postiz rejected the API key (401)', 401);
  if (!res.ok) throw await readError(res, 'Postiz');
  const list = (await res.json()) as Integration[];
  const found = list.find((i) => i.id === ctx.config.integrationId);
  if (!found) {
    throw new ConnectorError(`Postiz channel ${ctx.config.integrationId} not found. Available: ${list.map((i) => `${i.id} (${i.identifier}: ${i.name})`).join(', ') || 'none'}`, 400);
  }
  if (found.disabled) throw new ConnectorError(`Postiz channel ${found.name} is disabled`, 400);
  return found;
}

export const postiz = defineConnector({
  id: 'postiz',
  category: 'publishing',
  name: 'Postiz',
  description: 'Hand posts to a Postiz instance (cloud or self-hosted) to reach X, LinkedIn, Threads, Bluesky, Pinterest and 25+ more networks.',
  docsUrl: 'https://docs.postiz.com/public-api',
  capabilities: ['publish:content'],
  scope: 'workspace',
  credentialsSchema,
  configSchema,

  async testConnection(ctx) {
    await integration(ctx);
  },

  publisher: {
    media: ['video', 'image', 'text'],
    optionsSchema,
    async publish(ctx, input) {
      const target = await integration(ctx);
      const o = optionsSchema.parse(input.options);
      const image: { id: string; path: string }[] = [];
      if (input.asset) {
        const form = new FormData();
        const bytes = await input.asset.read();
        form.append('file', new Blob([bytes as Uint8Array<ArrayBuffer>], { type: input.asset.mimeType }), input.asset.name);
        const up = await ctx.fetch(`${ctx.config.baseUrl}/upload`, { method: 'POST', headers: { Authorization: ctx.credentials.apiKey }, body: form, signal: ctx.signal });
        if (!up.ok) throw await readError(up, 'Postiz upload');
        const file = (await up.json()) as { id: string; path: string };
        image.push({ id: file.id, path: file.path });
      }
      const body = {
        type: ctx.config.mode,
        date: new Date().toISOString(),
        shortLink: false,
        tags: [],
        posts: [
          {
            integration: { id: target.id },
            value: [{ content: input.caption, image }],
            settings: { ...ctx.config.settings, ...o.settings, ...(input.title && target.identifier === 'youtube' ? { title: input.title } : {}), __type: target.identifier },
          },
        ],
      };
      const res = await ctx.fetch(`${ctx.config.baseUrl}/posts`, {
        method: 'POST',
        headers: { Authorization: ctx.credentials.apiKey, 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: ctx.signal,
      });
      if (res.status === 429) throw new ConnectorError('Postiz rate limit reached (posts per hour); try again later', 429);
      if (!res.ok) throw await readError(res, 'Postiz');
      const out = (await res.json()) as { postId: string; integration: string }[];
      const postId = out[0]?.postId;
      if (!postId) throw new ConnectorError('Postiz did not return a post id', 502);
      return { status: ctx.config.mode === 'draft' ? 'draft' : 'queued', externalId: postId };
    },
  },
});

export default postiz;
