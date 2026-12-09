import { tables } from '@orbitry/db';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { actorRef, canAccessApp, requireScope, type Actor } from '../actor';
import type { CoreContext } from '../context';
import { badRequest, notFound } from '../errors';
import { newId } from '../ids';
import { auditService } from './audit';
import { contentService } from './content';
import { isPublicHttpUrl } from '../net';

const renderInput = z.object({
  template: z.string().min(1),
  appId: z.string().nullish(),
  props: z.record(z.string(), z.unknown()).default({}),
  /** Asset-backed props: prop name -> asset id, e.g. { mediaUrl: "ast_..." }. */
  assets: z.record(z.string(), z.string()).default({}),
  /** Each variant is merged over props and rendered as its own video (A/B hooks, colors, CTAs). */
  variants: z.array(z.record(z.string(), z.unknown())).max(10).default([]),
});

type RenderRow = typeof tables.videoRenders.$inferSelect;

/** Renders run one at a time per process: each one keeps a browser and the CPU busy. */
const queues = new WeakMap<CoreContext, Promise<unknown>>();

export function videosService(ctx: CoreContext) {
  const { db } = ctx;
  const v = tables.videoRenders;
  const content = contentService(ctx);
  const audit = auditService(ctx);

  function renderer() {
    if (!ctx.videoRenderer) {
      throw badRequest('Video rendering is not enabled on this server. Install @orbitry/video and set ORBITRY_VIDEO=remotion (see README: Remotion license).');
    }
    return ctx.videoRenderer;
  }

  async function runOne(row: RenderRow) {
    const r = renderer();
    await db.update(v).set({ status: 'rendering', progress: 0 }).where(eq(v.id, row.id));
    let last = 0;
    try {
      const out = await r.render(row.template, row.props, (p) => {
        if (p - last < 0.1) return;
        last = p;
        void db.update(v).set({ progress: Math.round(p * 100) / 100 }).where(eq(v.id, row.id));
      });
      const system: Actor = { type: 'system', workspaceId: row.workspaceId };
      const asset = await content.upload(system, { name: `${row.template}-${row.id}.mp4`, bytes: out.bytes, appId: row.appId });
      await db.update(v).set({ status: 'done', progress: 1, assetId: asset.id, finishedAt: new Date() }).where(eq(v.id, row.id));
    } catch (err) {
      await db
        .update(v)
        .set({ status: 'failed', error: (err as Error).message.slice(0, 1000), finishedAt: new Date() })
        .where(eq(v.id, row.id));
    }
  }

  function enqueue(rows: RenderRow[]) {
    let chain = queues.get(ctx) ?? Promise.resolve();
    for (const row of rows) chain = chain.then(() => runOne(row)).catch((err) => ctx.logger.error('render failed', { error: (err as Error).message }));
    queues.set(ctx, chain);
    return chain;
  }

  return {
    templates() {
      return ctx.videoRenderer ? ctx.videoRenderer.templates() : [];
    },

    /** Queue one render per variant (or one for the base props). Returns the queued jobs. */
    async render(actor: Actor, raw: unknown) {
      requireScope(actor, 'content:write');
      const input = renderInput.parse(raw);
      const r = renderer();
      const template = r.templates().find((t) => t.id === input.template);
      if (!template) throw badRequest(`Unknown template ${input.template}. Known: ${r.templates().map((t) => t.id).join(', ')}`);
      if (input.appId && !canAccessApp(actor, input.appId)) throw notFound('App');

      // Resolve asset-backed props to signed URLs the renderer's browser can load.
      const fromAssets: Record<string, unknown> = {};
      for (const [prop, assetId] of Object.entries(input.assets)) {
        const kinds = template.assetProps[prop];
        if (!kinds) throw badRequest(`${input.template} has no asset prop "${prop}". Asset props: ${Object.keys(template.assetProps).join(', ')}`);
        const [asset] = await db
          .select()
          .from(tables.assets)
          .where(and(eq(tables.assets.id, assetId), eq(tables.assets.workspaceId, actor.workspaceId)));
        if (!asset) throw notFound(`Asset ${assetId}`);
        if (!kinds.includes(asset.kind)) throw badRequest(`"${prop}" takes ${kinds.join(' or ')}, got ${asset.kind}`);
        fromAssets[prop] = content.signedUrl(asset, 24 * 3600);
        if (prop === 'mediaUrl') fromAssets.mediaKind = asset.kind;
      }

      const variants = input.variants.length ? input.variants : [{}];
      const propsList = variants.map((variant) => {
        const merged = { ...input.props, ...variant, ...fromAssets };
        for (const prop of Object.keys(template.assetProps)) {
          const v = merged[prop];
          if (v === undefined || v === null || fromAssets[prop] !== undefined) continue;
          // The renderer's browser loads these on the server: no file:, data: or private hosts.
          if (typeof v !== 'string' || !isPublicHttpUrl(v)) throw badRequest(`"${prop}" must be a library asset or a public http(s) URL`);
        }
        try {
          return r.validate ? r.validate(input.template, merged) : merged;
        } catch (err) {
          throw badRequest(`Invalid props: ${(err as Error).message}`);
        }
      });

      const ref = actorRef(actor);
      const rows = await db
        .insert(v)
        .values(
          propsList.map((props) => ({
            id: newId('vid'),
            workspaceId: actor.workspaceId,
            appId: input.appId ?? null,
            template: input.template,
            props,
            status: 'queued' as const,
            createdBy: ref.actorId,
          })),
        )
        .returning();
      await audit.record(actor, 'video.render_requested', undefined, { template: input.template, count: rows.length });
      void enqueue(rows);
      return rows;
    },

    async list(actor: Actor, q: { status?: string[]; limit?: number } = {}) {
      requireScope(actor, 'content:read');
      const where = [eq(v.workspaceId, actor.workspaceId)];
      if (q.status?.length) where.push(inArray(v.status, q.status as RenderRow['status'][]));
      const rows = await db.select().from(v).where(and(...where)).orderBy(desc(v.createdAt)).limit(Math.min(q.limit ?? 50, 200));
      return rows.filter((r) => !r.appId || canAccessApp(actor, r.appId));
    },

    async get(actor: Actor, id: string) {
      requireScope(actor, 'content:read');
      const [row] = await db.select().from(v).where(and(eq(v.id, id), eq(v.workspaceId, actor.workspaceId)));
      if (!row || (row.appId && !canAccessApp(actor, row.appId))) throw notFound('Render');
      return row;
    },

    /** Wait for queued renders (tests, graceful shutdown). */
    idle() {
      return queues.get(ctx) ?? Promise.resolve();
    },

    /** On boot: renders interrupted by a restart are marked failed instead of hanging forever. */
    async failInterrupted() {
      const res = await db
        .update(v)
        .set({ status: 'failed', error: 'Interrupted by a server restart; render it again', finishedAt: new Date() })
        .where(inArray(v.status, ['queued', 'rendering']))
        .returning({ id: v.id });
      return res.length;
    },
  };
}
