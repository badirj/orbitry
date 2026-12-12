import { tables } from '@orbitry/db';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { canAccessApp, requireScope, type Actor } from '../actor';
import type { CoreContext } from '../context';
import { notFound } from '../errors';
import { newId } from '../ids';
import { auditService } from './audit';
import { assertWithinPlan } from '../plans';

export const appInput = z.object({
  name: z.string().trim().min(1).max(100),
  iosBundleId: z.string().trim().max(200).nullish(),
  iosAppStoreId: z
    .string()
    .trim()
    .regex(/^\d+$/, 'App Store id is numeric')
    .nullish(),
  androidPackage: z.string().trim().max(200).nullish(),
  iconUrl: z.url().nullish(),
  iosTeamId: z.string().trim().regex(/^[A-Z0-9]{10}$/, 'Apple team id: 10 letters/digits').nullish(),
  androidCertSha256: z
    .array(z.string().trim().toUpperCase().regex(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/, 'SHA-256 fingerprint like AB:CD:…'))
    .max(5)
    .optional(),
});
export const appPatch = appInput.partial();

export type App = typeof tables.apps.$inferSelect;

export function appsService(ctx: CoreContext) {
  const { db } = ctx;
  const audit = auditService(ctx);

  async function get(actor: Actor, appId: string): Promise<App> {
    requireScope(actor, 'apps:read');
    const [app] = await db
      .select()
      .from(tables.apps)
      .where(and(eq(tables.apps.id, appId), eq(tables.apps.workspaceId, actor.workspaceId)));
    if (!app || !canAccessApp(actor, app.id)) throw notFound('App');
    return app;
  }

  return {
    get,

    async list(actor: Actor): Promise<App[]> {
      requireScope(actor, 'apps:read');
      const where =
        actor.type === 'api_key' && actor.appIds
          ? and(eq(tables.apps.workspaceId, actor.workspaceId), inArray(tables.apps.id, actor.appIds))
          : eq(tables.apps.workspaceId, actor.workspaceId);
      return db.select().from(tables.apps).where(where).orderBy(tables.apps.createdAt);
    },

    async create(actor: Actor, raw: unknown): Promise<App> {
      requireScope(actor, 'apps:write');
      const input = appInput.parse(raw);
      await assertWithinPlan(ctx, actor.workspaceId, 'apps');
      const [app] = await db
        .insert(tables.apps)
        .values({ id: newId('app'), workspaceId: actor.workspaceId, ...input })
        .returning();
      await audit.record(actor, 'app.created', { type: 'app', id: app!.id }, { name: app!.name });
      return app!;
    },

    async update(actor: Actor, appId: string, raw: unknown): Promise<App> {
      requireScope(actor, 'apps:write');
      await get(actor, appId);
      const patch = appPatch.parse(raw);
      const [app] = await db.update(tables.apps).set(patch).where(eq(tables.apps.id, appId)).returning();
      await audit.record(actor, 'app.updated', { type: 'app', id: appId }, patch);
      return app!;
    },

    async remove(actor: Actor, appId: string): Promise<void> {
      requireScope(actor, 'apps:write');
      const app = await get(actor, appId);
      await db.delete(tables.apps).where(eq(tables.apps.id, appId));
      await audit.record(actor, 'app.deleted', { type: 'app', id: appId }, { name: app.name });
    },
  };
}
