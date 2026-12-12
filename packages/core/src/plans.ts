import { tables, type Database } from '@orbitry/db';
import { and, count, eq, gt, isNull, ne } from 'drizzle-orm';
import { planLimit } from './errors';

export type PlanId = 'free' | 'pro' | 'studio';
export type LimitKey = 'apps' | 'connections' | 'members' | 'competitors';

export interface Plan {
  id: PlanId;
  name: string;
  tagline: string;
  /** Display prices in USD; the charged amount comes from the Stripe price. */
  price: { month: number; year: number };
  limits: Record<LimitKey, number | null>;
  /** How many market moves are shown in full; the rest are blurred. Null: all. */
  movesVisible: number | null;
  features: string[];
}

/** Plans of the hosted service. A self-hosted Orbitry has no limits. */
export const PLANS: Plan[] = [
  {
    id: 'free',
    name: 'Free',
    tagline: 'One app, its real numbers.',
    price: { month: 0, year: 0 },
    limits: { apps: 1, connections: 3, members: 1, competitors: 2 },
    movesVisible: 5,
    features: ['1 app', '3 data sources', '2 competitors', 'The latest 5 market moves', 'Insights, goals and weekly report', 'AI agents over MCP'],
  },
  {
    id: 'pro',
    name: 'Pro',
    tagline: 'For an indie developer growing a few apps.',
    price: { month: 29, year: 288 },
    limits: { apps: 3, connections: null, members: 3, competitors: 10 },
    movesVisible: null,
    features: ['3 apps', 'Every data source', '10 competitors', 'Every market move', '3 teammates', 'Everything in Free'],
  },
  {
    id: 'studio',
    name: 'Studio',
    tagline: 'For studios running a portfolio.',
    price: { month: 79, year: 792 },
    limits: { apps: null, connections: null, members: 10, competitors: null },
    movesVisible: null,
    features: ['Unlimited apps', 'Unlimited competitors', '10 teammates', 'Priority support', 'Everything in Pro'],
  },
];

export const planById = (id: string | null | undefined) => PLANS.find((p) => p.id === id) ?? PLANS[0]!;

const LIMIT_NAMES: Record<LimitKey, [string, string]> = {
  apps: ['app', 'apps'],
  connections: ['data source', 'data sources'],
  members: ['teammate', 'teammates'],
  competitors: ['competitor', 'competitors'],
};

/** What a workspace uses today, counted the way the limits count. */
export async function usageOf(db: Database, workspaceId: string): Promise<Record<LimitKey, number>> {
  const one = async (q: Promise<{ n: number }[]>) => (await q)[0]?.n ?? 0;
  const [apps, connections, members, invites, competitors] = await Promise.all([
    one(db.select({ n: count() }).from(tables.apps).where(eq(tables.apps.workspaceId, workspaceId))),
    // The sandbox is demo data, not a source.
    one(db.select({ n: count() }).from(tables.connections).where(and(eq(tables.connections.workspaceId, workspaceId), ne(tables.connections.provider, 'sandbox')))),
    one(db.select({ n: count() }).from(tables.memberships).where(eq(tables.memberships.workspaceId, workspaceId))),
    one(
      db
        .select({ n: count() })
        .from(tables.invites)
        .where(and(eq(tables.invites.workspaceId, workspaceId), isNull(tables.invites.acceptedAt), gt(tables.invites.expiresAt, new Date()))),
    ),
    one(db.select({ n: count() }).from(tables.competitors).where(eq(tables.competitors.workspaceId, workspaceId))),
  ]);
  return { apps, connections, members: members + invites, competitors };
}

/**
 * Refuse adding one more `key` when the plan is full. Only on the hosted service (`cloud`).
 * Throws a 402 `plan_limit` error the dashboard turns into an upgrade prompt.
 */
export async function assertWithinPlan(ctx: { db: Database; cloud: boolean }, workspaceId: string, key: LimitKey) {
  if (!ctx.cloud) return;
  const [ws] = await ctx.db.select({ plan: tables.workspaces.plan }).from(tables.workspaces).where(eq(tables.workspaces.id, workspaceId));
  const plan = planById(ws?.plan);
  const max = plan.limits[key];
  if (max === null) return;
  const used = (await usageOf(ctx.db, workspaceId))[key];
  if (used >= max) {
    const [one, many] = LIMIT_NAMES[key];
    const next = PLANS.find((p) => p.limits[key] === null || (p.limits[key] ?? 0) > max);
    throw planLimit(`The ${plan.name} plan includes ${max} ${max === 1 ? one : many}.${next ? ` ${next.name} has ${next.limits[key] ?? 'unlimited'}.` : ''}`, {
      limit: key,
      max,
      plan: plan.id,
      upgradeTo: next?.id ?? null,
    });
  }
}
