import { createHash } from 'node:crypto';
import type { AnyConnector, PublishAsset } from '@orbitry/connector-sdk';
import { tables } from '@orbitry/db';
import { and, asc, desc, eq, inArray, lte } from 'drizzle-orm';
import { z } from 'zod';
import { actorRef, canAccessApp, requireScope, type Actor } from '../actor';
import type { CoreContext } from '../context';
import { badRequest, conflict, notFound } from '../errors';
import { decidePublishing } from '../guardrails';
import { newId } from '../ids';
import { loadConnection, type ActionHandler } from './actions';
import { auditService } from './audit';
import { notifyService } from './notify';
import { settingsService } from './settings';

const MIME: Record<string, 'video' | 'image'> = {
  'video/mp4': 'video',
  'video/quicktime': 'video',
  'image/jpeg': 'image',
  'image/png': 'image',
  'image/webp': 'image',
};

/** Sniff the real type instead of trusting the client. */
export function sniffMime(b: Uint8Array): string | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.slice(from, to));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && ascii(1, 4) === 'PNG') return 'image/png';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (ascii(4, 8) === 'ftyp') return ascii(8, 10) === 'qt' ? 'video/quicktime' : 'video/mp4';
  return null;
}

const targetInput = z.object({ connectionId: z.string(), options: z.record(z.string(), z.unknown()).default({}) });
const postInput = z.object({
  appId: z.string().nullish(),
  assetId: z.string().nullish(),
  title: z.string().trim().max(200).nullish(),
  caption: z.string().max(5000).default(''),
  targets: z.array(targetInput).min(1).max(20),
  /** Calendar position for a draft (ISO time). */
  plannedAt: z.iso.datetime({ offset: true }).nullish(),
});
// Not postInput.partial(): partial() keeps `.default('')`, so a patch without caption would wipe it.
const postPatch = postInput.extend({ caption: z.string().max(5000).optional() }).partial();

type PostRow = typeof tables.posts.$inferSelect;
type TargetRow = typeof tables.postTargets.$inferSelect;
type AssetRow = typeof tables.assets.$inferSelect;

const ASSET_URL_TTL_S = 6 * 3600;

/** Hand an asset to a connector: metadata, a signed public URL and a lazy reader. */
export function toPublishAsset(ctx: CoreContext, asset: AssetRow, url: string): PublishAsset {
  return {
    name: asset.name,
    mimeType: asset.mimeType,
    size: asset.size,
    kind: asset.kind,
    url,
    read: async () => {
      const bytes = await ctx.storage.get(asset.storageKey);
      if (!bytes) throw new Error(`Asset ${asset.id} is missing from storage`);
      return bytes;
    },
  };
}

/** One background publishing run at a time per core (keyed by context). */
const inflight = new WeakMap<CoreContext, Promise<unknown>>();

export function contentService(ctx: CoreContext) {
  const { db } = ctx;
  const a = tables.assets;
  const p = tables.posts;
  const pt = tables.postTargets;
  const audit = auditService(ctx);
  const notify = notifyService(ctx);

  function signedUrl(asset: AssetRow, ttlSeconds = ASSET_URL_TTL_S) {
    const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
    const ext = asset.mimeType.split('/')[1] === 'quicktime' ? 'mov' : asset.mimeType.split('/')[1];
    const sig = ctx.box.sign(`asset:${asset.id}:${exp}`);
    return `${ctx.publicUrl}/media/${asset.id}.${ext}?exp=${exp}&sig=${sig}`;
  }

  async function assetOf(actor: Actor, id: string) {
    const [row] = await db.select().from(a).where(and(eq(a.id, id), eq(a.workspaceId, actor.workspaceId)));
    if (!row || (row.appId && !canAccessApp(actor, row.appId))) throw notFound('Asset');
    return row;
  }

  async function postOf(actor: Actor, id: string) {
    const [row] = await db.select().from(p).where(and(eq(p.id, id), eq(p.workspaceId, actor.workspaceId)));
    if (!row || (row.appId && !canAccessApp(actor, row.appId))) throw notFound('Post');
    return row;
  }

  async function present(post: PostRow) {
    const targets = await db.select().from(pt).where(eq(pt.postId, post.id)).orderBy(asc(pt.provider));
    return { ...post, targets };
  }

  /** Validate targets: connection in this workspace, has a publisher that accepts the media. */
  async function checkTargets(actor: Actor, targets: z.infer<typeof targetInput>[], asset: AssetRow | null, appId: string | null) {
    const ids = [...new Set(targets.map((t) => t.connectionId))];
    if (ids.length !== targets.length) throw badRequest('Each connection can appear once');
    const rows = await db
      .select()
      .from(tables.connections)
      .where(and(eq(tables.connections.workspaceId, actor.workspaceId), inArray(tables.connections.id, ids)));
    return targets.map((t) => {
      const con = rows.find((r) => r.id === t.connectionId);
      if (!con || (con.appId && !canAccessApp(actor, con.appId))) throw notFound(`Connection ${t.connectionId}`);
      if (appId && con.appId && con.appId !== appId) throw badRequest(`Connection ${con.name} belongs to another app`);
      const pub = ctx.registry.get(con.provider)?.publisher;
      if (!pub) throw badRequest(`${con.provider} cannot publish content`);
      const media = asset ? asset.kind : 'text';
      if (!pub.media.includes(media)) throw badRequest(`${con.provider} does not accept ${media} posts`);
      const options = pub.optionsSchema ? (pub.optionsSchema.parse(t.options) as Record<string, unknown>) : t.options;
      return { connection: con, options };
    });
  }

  async function publishTarget(post: PostRow, asset: AssetRow | null, target: TargetRow) {
    const { connector, actionCtx } = await loadConnection(ctx, target.connectionId);
    const pub = (connector as AnyConnector).publisher!;
    const media: PublishAsset | null = asset ? toPublishAsset(ctx, asset, signedUrl(asset)) : null;
    await db.update(pt).set({ status: 'publishing', attempts: target.attempts + 1, error: null }).where(eq(pt.id, target.id));
    try {
      const res = await pub.publish(actionCtx, { caption: post.caption, title: post.title, asset: media, options: target.options });
      await db
        .update(pt)
        .set({
          status: res.status,
          externalId: res.externalId,
          url: res.url ?? null,
          publishedAt: res.status === 'published' ? new Date() : null,
        })
        .where(eq(pt.id, target.id));
    } catch (err) {
      await db.update(pt).set({ status: 'failed', error: (err as Error).message.slice(0, 1000) }).where(eq(pt.id, target.id));
    }
  }

  /** Recompute the post status from its targets. */
  async function settle(postId: string) {
    const targets = await db.select().from(pt).where(eq(pt.postId, postId));
    const busy = targets.some((t) => ['pending', 'publishing', 'processing'].includes(t.status));
    if (busy) return;
    const failed = targets.filter((t) => t.status === 'failed').length;
    const status = failed === 0 ? 'published' : failed === targets.length ? 'failed' : 'partial';
    const [post] = await db.update(p).set({ status, updatedAt: new Date() }).where(and(eq(p.id, postId), eq(p.status, 'publishing'))).returning();
    if (post && failed) {
      const errs = targets.filter((t) => t.status === 'failed').map((t) => `${t.provider}: ${t.error}`);
      void notify.send(post.workspaceId, `Orbitry: post ${status === 'failed' ? 'failed' : 'partly failed'}\n${errs.join('\n')}`);
    }
  }

  return {
    signedUrl,

    /** Verify a signed media URL and return the bytes. */
    async serveSigned(id: string, exp: number, sig: string) {
      if (!Number.isFinite(exp) || exp < Date.now() / 1000 || !ctx.box.verify(`asset:${id}:${exp}`, sig)) return null;
      const [row] = await db.select().from(a).where(eq(a.id, id));
      if (!row) return null;
      const bytes = await ctx.storage.get(row.storageKey);
      return bytes ? { bytes, mimeType: row.mimeType } : null;
    },

    async upload(actor: Actor, input: { name: string; bytes: Uint8Array; appId?: string | null }) {
      requireScope(actor, 'content:write');
      if (input.bytes.length === 0) throw badRequest('Empty file');
      if (input.bytes.length > ctx.maxUploadBytes) throw badRequest(`File is larger than ${Math.round(ctx.maxUploadBytes / 1048576)} MB`);
      const mimeType = sniffMime(input.bytes);
      if (!mimeType) throw badRequest('Unsupported file: upload MP4/MOV video or JPEG/PNG/WebP images');
      if (input.appId && !canAccessApp(actor, input.appId)) throw notFound('App');
      const id = newId('ast');
      const storageKey = `${actor.workspaceId}/${id}`;
      await ctx.storage.put(storageKey, input.bytes);
      const [row] = await db
        .insert(a)
        .values({
          id,
          workspaceId: actor.workspaceId,
          appId: input.appId ?? null,
          name: input.name.slice(0, 200) || id,
          mimeType,
          kind: MIME[mimeType]!,
          size: input.bytes.length,
          sha256: createHash('sha256').update(input.bytes).digest('hex'),
          storageKey,
          createdBy: actorRef(actor).actorId,
        })
        .returning();
      await audit.record(actor, 'asset.uploaded', { type: 'asset', id }, { name: row!.name, size: row!.size, mimeType });
      return row!;
    },

    async listAssets(actor: Actor, appId?: string) {
      requireScope(actor, 'content:read');
      const where = [eq(a.workspaceId, actor.workspaceId)];
      if (appId) where.push(eq(a.appId, appId));
      const rows = await db.select().from(a).where(and(...where)).orderBy(desc(a.createdAt)).limit(200);
      return rows.filter((r) => !r.appId || canAccessApp(actor, r.appId));
    },

    async removeAsset(actor: Actor, id: string) {
      requireScope(actor, 'content:write');
      const row = await assetOf(actor, id);
      const used = await db.select({ id: p.id }).from(p).where(eq(p.assetId, id)).limit(1);
      if (used.length) throw conflict('Asset is used by a post');
      await db.delete(a).where(eq(a.id, id));
      await ctx.storage.remove(row.storageKey);
      await audit.record(actor, 'asset.deleted', { type: 'asset', id });
    },

    async createPost(actor: Actor, raw: unknown) {
      requireScope(actor, 'content:write');
      const input = postInput.parse(raw);
      const asset = input.assetId ? await assetOf(actor, input.assetId) : null;
      if (!asset && !input.caption.trim()) throw badRequest('A post needs a caption or an asset');
      const targets = await checkTargets(actor, input.targets, asset, input.appId ?? null);
      const id = newId('pst');
      await db.insert(p).values({
        id,
        workspaceId: actor.workspaceId,
        appId: input.appId ?? targets.find((t) => t.connection.appId)?.connection.appId ?? null,
        assetId: asset?.id ?? null,
        title: input.title ?? null,
        caption: input.caption,
        plannedAt: input.plannedAt ? new Date(input.plannedAt) : null,
        status: 'draft',
        createdBy: actorRef(actor).actorId,
      });
      await db.insert(pt).values(
        targets.map((t) => ({ id: newId('ptg'), postId: id, connectionId: t.connection.id, provider: t.connection.provider, options: t.options, status: 'pending' as const })),
      );
      await audit.record(actor, 'post.created', { type: 'post', id }, { targets: targets.map((t) => t.connection.provider) });
      return present((await db.select().from(p).where(eq(p.id, id)))[0]!);
    },

    async updatePost(actor: Actor, id: string, raw: unknown) {
      requireScope(actor, 'content:write');
      const post = await postOf(actor, id);
      if (post.status !== 'draft') throw conflict(`Only drafts can be edited (post is ${post.status})`);
      const patch = postPatch.parse(raw);
      const assetId = patch.assetId === undefined ? post.assetId : patch.assetId;
      const asset = assetId ? await assetOf(actor, assetId) : null;
      if (patch.targets) {
        const targets = await checkTargets(actor, patch.targets, asset, post.appId);
        await db.delete(pt).where(eq(pt.postId, id));
        await db.insert(pt).values(
          targets.map((t) => ({ id: newId('ptg'), postId: id, connectionId: t.connection.id, provider: t.connection.provider, options: t.options, status: 'pending' as const })),
        );
      }
      await db
        .update(p)
        .set({
          assetId: asset?.id ?? null,
          title: patch.title === undefined ? post.title : patch.title,
          caption: patch.caption ?? post.caption,
          plannedAt: patch.plannedAt === undefined ? post.plannedAt : patch.plannedAt ? new Date(patch.plannedAt) : null,
          updatedAt: new Date(),
        })
        .where(eq(p.id, id));
      return present((await db.select().from(p).where(eq(p.id, id)))[0]!);
    },

    async removePost(actor: Actor, id: string) {
      requireScope(actor, 'content:write');
      const post = await postOf(actor, id);
      if (post.status === 'publishing') throw conflict('Post is publishing');
      await db.delete(p).where(eq(p.id, id));
      await audit.record(actor, 'post.deleted', { type: 'post', id });
    },

    async getPost(actor: Actor, id: string) {
      requireScope(actor, 'content:read');
      return present(await postOf(actor, id));
    },

    async listPosts(actor: Actor, q: { appId?: string; status?: string[]; limit?: number } = {}) {
      requireScope(actor, 'content:read');
      const where = [eq(p.workspaceId, actor.workspaceId)];
      if (q.appId) where.push(eq(p.appId, q.appId));
      if (q.status?.length) where.push(inArray(p.status, q.status as PostRow['status'][]));
      const rows = await db.select().from(p).where(and(...where)).orderBy(desc(p.createdAt)).limit(Math.min(q.limit ?? 50, 200));
      return Promise.all(rows.filter((r) => !r.appId || canAccessApp(actor, r.appId)).map(present));
    },

    /** Mark a draft as scheduled (called by the approved content.publish action). */
    async schedule(postId: string, at: Date) {
      const [row] = await db
        .update(p)
        .set({ status: 'scheduled', scheduledAt: at, updatedAt: new Date() })
        .where(and(eq(p.id, postId), eq(p.status, 'draft')))
        .returning();
      if (!row) throw conflict('Post is no longer a draft');
      return row;
    },

    /** Move an already-approved scheduled post to another time. Its approval covered the content, not the minute. */
    async reschedule(actor: Actor, id: string, at: Date) {
      requireScope(actor, 'content:write');
      const post = await postOf(actor, id);
      if (post.status !== 'scheduled') throw conflict(`Only scheduled posts can be moved (post is ${post.status})`);
      if (at.getTime() < Date.now() - 60_000) throw badRequest('Pick a time in the future');
      const [row] = await db.update(p).set({ scheduledAt: at, updatedAt: new Date() }).where(and(eq(p.id, id), eq(p.status, 'scheduled'))).returning();
      if (!row) throw conflict('Post started publishing');
      await audit.record(actor, 'post.rescheduled', { type: 'post', id }, { from: post.scheduledAt, to: at.toISOString() });
      return present(row);
    },

    /** Start a publishing run in the background (uploads can take minutes). Runs are chained, never parallel. */
    kick() {
      const next = (inflight.get(ctx) ?? Promise.resolve())
        .then(() => this.runDue())
        .catch((err) => ctx.logger.error('background publish failed', { error: (err as Error).message }));
      inflight.set(ctx, next);
      return next;
    },

    /** Resolves when background publishing started so far has finished. */
    idle() {
      return inflight.get(ctx) ?? Promise.resolve();
    },

    /** Scheduler: publish due posts, then poll targets that are still processing. */
    async runDue(now = new Date()) {
      const due = await db.select().from(p).where(and(eq(p.status, 'scheduled'), lte(p.scheduledAt, now)));
      let published = 0;
      for (const post of due) {
        const claimed = await db.update(p).set({ status: 'publishing' }).where(and(eq(p.id, post.id), eq(p.status, 'scheduled'))).returning();
        if (!claimed.length) continue;
        const asset = post.assetId ? ((await db.select().from(a).where(eq(a.id, post.assetId)))[0] ?? null) : null;
        const targets = await db.select().from(pt).where(and(eq(pt.postId, post.id), eq(pt.status, 'pending')));
        for (const t of targets) await publishTarget(post, asset, t);
        await settle(post.id);
        published++;
      }

      const processing = await db.select().from(pt).where(eq(pt.status, 'processing'));
      for (const t of processing) {
        // Claim it, so two runs never publish the same Instagram container twice.
        const claimed = await db.update(pt).set({ status: 'publishing' }).where(and(eq(pt.id, t.id), eq(pt.status, 'processing'))).returning({ id: pt.id });
        if (!claimed.length) continue;
        try {
          const { connector, actionCtx } = await loadConnection(ctx, t.connectionId);
          const check = connector.publisher?.checkStatus;
          if (!check || !t.externalId) {
            await db.update(pt).set({ status: 'processing' }).where(eq(pt.id, t.id));
            continue;
          }
          const res = await check(actionCtx, t.externalId);
          if (res.status === 'processing') {
            await db.update(pt).set({ status: 'processing' }).where(eq(pt.id, t.id));
            continue;
          }
          await db
            .update(pt)
            .set(
              res.status === 'failed'
                ? { status: 'failed', error: res.error }
                : { status: res.status, externalId: res.externalId, url: res.url ?? t.url, publishedAt: res.status === 'published' ? new Date() : null },
            )
            .where(eq(pt.id, t.id));
          await settle(t.postId);
        } catch (err) {
          await db.update(pt).set({ status: 'processing' }).where(eq(pt.id, t.id));
          ctx.logger.warn('publish status check failed', { targetId: t.id, error: (err as Error).message });
        }
      }
      return { published };
    },
  };
}

/** content.publish: schedule (or publish now) a draft through guardrails. */
export function contentHandlers(ctx: CoreContext): ActionHandler[] {
  const settings = settingsService(ctx);
  const content = contentService(ctx);
  return [
    {
      kind: 'content.publish',
      scope: 'content:write',
      async prepare(actor, raw, requester) {
        const q = z.object({ postId: z.string(), scheduledAt: z.iso.datetime({ offset: true }).nullish() }).parse(raw);
        const post = await content.getPost(actor, q.postId);
        if (post.status !== 'draft') throw conflict(`Post is ${post.status}`);
        const decision = decidePublishing(await settings.guardrails(actor.workspaceId), requester);
        const when = q.scheduledAt ?? 'now';
        return {
          appId: post.appId,
          connectionId: null,
          targetType: 'post',
          targetId: post.id,
          params: { postId: post.id, scheduledAt: q.scheduledAt ?? null },
          diff: { status: ['draft', when === 'now' ? 'publish now' : `scheduled ${when}`] },
          decision,
          summary: `Publish "${(post.title || post.caption).slice(0, 60)}" to ${post.targets.map((t) => t.provider).join(', ')} (${when})`,
        };
      },
      async execute(req) {
        const at = req.params.scheduledAt ? new Date(String(req.params.scheduledAt)) : new Date();
        await content.schedule(req.targetId!, at);
        // "Now" means now, not at the next scheduler tick; but never block the request on uploads.
        if (at.getTime() <= Date.now()) void content.kick();
        return { status: 'scheduled', scheduledAt: at.toISOString() };
      },
    },
  ];
}
