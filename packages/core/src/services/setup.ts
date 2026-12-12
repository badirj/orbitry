import { tables } from '@orbitry/db';
import { and, count, eq, isNotNull } from 'drizzle-orm';
import { requireScope, type Actor } from '../actor';
import type { CoreContext } from '../context';

export type SetupStepId = 'app' | 'store' | 'revenue' | 'growth' | 'goal' | 'watch' | 'alerts' | 'agent' | 'team';
export interface SetupStep {
  id: SetupStepId;
  done: boolean;
  /** Steps a workspace can do without but most will want. */
  optional: boolean;
}

const STORES = ['app-store-connect', 'google-play'];
const GROWTH = ['meta-ads', 'google-ads', 'tiktok-ads', 'apple-ads', 'appsflyer', 'adjust', 'posthog', 'amplitude', 'ga4'];

/** What a workspace has set up so far, for the getting-started checklist. Read-only and cheap. */
export function setupService(ctx: CoreContext) {
  const { db } = ctx;
  const n = async (q: Promise<{ n: number }[]>) => Number((await q)[0]?.n ?? 0);

  return {
    async status(actor: Actor) {
      requireScope(actor, 'apps:read');
      const ws = actor.workspaceId;
      const conns = await db
        .select({ provider: tables.connections.provider })
        .from(tables.connections)
        .where(eq(tables.connections.workspaceId, ws));
      const providers = new Set(conns.map((c) => c.provider));
      const [apps, goals, keywords, competitors, members, invites, usedKeys, settings] = await Promise.all([
        n(db.select({ n: count() }).from(tables.apps).where(eq(tables.apps.workspaceId, ws))),
        n(db.select({ n: count() }).from(tables.goals).where(eq(tables.goals.workspaceId, ws))),
        n(db.select({ n: count() }).from(tables.asoKeywords).where(eq(tables.asoKeywords.workspaceId, ws))),
        n(db.select({ n: count() }).from(tables.competitors).where(eq(tables.competitors.workspaceId, ws))),
        n(db.select({ n: count() }).from(tables.memberships).where(eq(tables.memberships.workspaceId, ws))),
        n(db.select({ n: count() }).from(tables.invites).where(eq(tables.invites.workspaceId, ws))),
        n(db.select({ n: count() }).from(tables.apiKeys).where(and(eq(tables.apiKeys.workspaceId, ws), isNotNull(tables.apiKeys.lastUsedAt)))),
        db.select({ hook: tables.workspaceSettings.notifyWebhookEnc }).from(tables.workspaceSettings).where(eq(tables.workspaceSettings.workspaceId, ws)),
      ]);
      const steps: SetupStep[] = [
        { id: 'app', done: apps > 0, optional: false },
        { id: 'store', done: STORES.some((p) => providers.has(p)), optional: false },
        { id: 'revenue', done: providers.has('revenuecat'), optional: false },
        { id: 'growth', done: GROWTH.some((p) => providers.has(p)), optional: true },
        { id: 'goal', done: goals > 0, optional: true },
        { id: 'watch', done: keywords + competitors > 0, optional: true },
        { id: 'alerts', done: !!settings[0]?.hook, optional: true },
        { id: 'agent', done: usedKeys > 0, optional: true },
        { id: 'team', done: members > 1 || invites > 0, optional: true },
      ];
      return { steps, done: steps.filter((s) => s.done).length, total: steps.length, demo: providers.has('sandbox') };
    },
  };
}
