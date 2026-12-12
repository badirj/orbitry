import { createHmac, timingSafeEqual } from 'node:crypto';
import { tables } from '@orbitry/db';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Actor } from '../actor';
import type { CoreContext } from '../context';
import { AppError, badRequest, forbidden, unauthorized } from '../errors';
import { PLANS, planById, usageOf, type PlanId } from '../plans';

export interface StripeBillingConfig {
  secretKey: string;
  webhookSecret: string;
  /** Stripe price ids per plan and interval. */
  prices: Partial<Record<`${Exclude<PlanId, 'free'>}_${'month' | 'year'}`, string>>;
}

const checkoutInput = z.object({ plan: z.enum(['pro', 'studio']), interval: z.enum(['month', 'year']).default('month') });

/** Stripe signs `${t}.${body}` with the endpoint secret; reject anything older than 5 minutes. Exported for tests. */
export function verifyStripeSignature(body: string, header: string | undefined, secret: string, now = Date.now()) {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=') as [string, string]).filter((p) => p.length === 2)) as Record<string, string>;
  const t = Number(parts.t);
  if (!t || Math.abs(now / 1000 - t) > 300) return false;
  const expected = createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
  const signatures = header
    .split(',')
    .filter((p) => p.startsWith('v1='))
    .map((p) => p.slice(3));
  return signatures.some((s) => s.length === expected.length && timingSafeEqual(Buffer.from(s), Buffer.from(expected)));
}

/** Stripe's API takes form-encoded bodies with bracketed keys. */
function form(params: Record<string, string | number | boolean | undefined>) {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined) body.set(k, String(v));
  return body;
}

interface StripeSubscription {
  id: string;
  customer: string;
  status: string;
  cancel_at_period_end?: boolean;
  current_period_end?: number;
  metadata?: Record<string, string>;
  items?: { data: { price: { id: string; recurring?: { interval?: string } }; current_period_end?: number }[] };
}

export function billingService(ctx: CoreContext) {
  const { db } = ctx;
  const ws = tables.workspaces;
  const stripe = ctx.billing;

  async function call<T>(path: string, params: Record<string, string | number | boolean | undefined> = {}, method = 'POST'): Promise<T> {
    if (!stripe) throw badRequest('Billing is not set up on this server');
    const res = await ctx.fetch(`https://api.stripe.com/v1${path}`, {
      method,
      headers: { authorization: `Bearer ${stripe.secretKey}`, 'content-type': 'application/x-www-form-urlencoded' },
      body: method === 'GET' ? undefined : form(params),
    });
    const json = (await res.json().catch(() => null)) as (T & { error?: { message?: string } }) | null;
    if (!res.ok) {
      ctx.logger.error('stripe error', { path, status: res.status, message: json?.error?.message });
      throw new AppError('upstream_error', `Stripe: ${json?.error?.message ?? `HTTP ${res.status}`}`);
    }
    return json as T;
  }

  function planOfPrice(priceId: string): { plan: PlanId; interval: 'month' | 'year' } | null {
    for (const [key, id] of Object.entries(stripe?.prices ?? {})) {
      if (id === priceId) {
        const [plan, interval] = key.split('_') as [PlanId, 'month' | 'year'];
        return { plan, interval };
      }
    }
    return null;
  }

  function requireOwner(actor: Actor) {
    if (actor.type !== 'user') throw forbidden('Billing is managed by people, not API keys');
    if (actor.role !== 'owner') throw forbidden('Only the workspace owner can change the plan');
    return actor;
  }

  async function workspace(id: string) {
    const [row] = await db.select().from(ws).where(eq(ws.id, id));
    if (!row) throw unauthorized('Sign in again');
    return row;
  }

  /** Apply a subscription to the workspace it belongs to. */
  async function applySubscription(sub: StripeSubscription) {
    const item = sub.items?.data[0];
    const mapped = item ? planOfPrice(item.price.id) : null;
    const live = ['active', 'trialing', 'past_due'].includes(sub.status);
    const periodEnd = item?.current_period_end ?? sub.current_period_end;
    const patch = {
      plan: (live && mapped ? mapped.plan : 'free') as PlanId,
      billingStatus: sub.status,
      billingInterval: live && mapped ? mapped.interval : null,
      stripeSubscriptionId: live ? sub.id : null,
      planRenewsAt: live && periodEnd ? new Date(periodEnd * 1000) : null,
      planCancelsAtPeriodEnd: Boolean(sub.cancel_at_period_end),
    };
    const byMeta = sub.metadata?.workspaceId;
    const where = byMeta ? eq(ws.id, byMeta) : eq(ws.stripeCustomerId, sub.customer);
    const res = await db.update(ws).set(byMeta ? { ...patch, stripeCustomerId: sub.customer } : patch).where(where).returning({ id: ws.id });
    if (!res.length) ctx.logger.warn('stripe subscription for an unknown workspace', { subscription: sub.id });
    else ctx.logger.info('plan changed', { workspaceId: res[0]!.id, plan: patch.plan, status: sub.status });
  }

  return {
    /** Plans, what this workspace uses and whether it can buy (GET /v1/billing). */
    async overview(actor: Actor) {
      const row = await workspace(actor.workspaceId);
      const plan = planById(row.plan);
      return {
        cloud: ctx.cloud,
        canPurchase: Boolean(stripe),
        plan: plan.id,
        status: row.billingStatus,
        interval: row.billingInterval,
        renewsAt: row.planRenewsAt,
        cancelsAtPeriodEnd: row.planCancelsAtPeriodEnd,
        hasBillingAccount: Boolean(row.stripeCustomerId),
        limits: ctx.cloud ? plan.limits : { apps: null, connections: null, members: null, competitors: null },
        usage: await usageOf(db, actor.workspaceId),
        plans: PLANS.map((p) => ({ ...p, available: p.id === 'free' || Boolean(stripe?.prices[`${p.id as 'pro'}_month`] || stripe?.prices[`${p.id as 'pro'}_year`]) })),
      };
    },

    /** Start Stripe Checkout for a plan; returns the URL to send the browser to. */
    async checkout(actor: Actor, raw: unknown) {
      const user = requireOwner(actor);
      const input = checkoutInput.parse(raw);
      const price = stripe?.prices[`${input.plan}_${input.interval}`];
      if (!stripe || !price) throw badRequest(`The ${input.plan} ${input.interval}ly plan is not on sale on this server`);
      const row = await workspace(actor.workspaceId);
      if (row.stripeSubscriptionId && row.plan !== 'free') throw badRequest('This workspace already has a subscription: change it in the billing portal');
      let customer = row.stripeCustomerId;
      if (!customer) {
        const [u] = await db.select({ email: tables.users.email, name: tables.users.name }).from(tables.users).where(eq(tables.users.id, user.userId));
        const created = await call<{ id: string }>('/customers', {
          email: u?.email,
          name: row.name,
          'metadata[workspaceId]': row.id,
        });
        customer = created.id;
        await db.update(ws).set({ stripeCustomerId: customer }).where(eq(ws.id, row.id));
      }
      const session = await call<{ url: string }>('/checkout/sessions', {
        mode: 'subscription',
        customer,
        client_reference_id: row.id,
        'line_items[0][price]': price,
        'line_items[0][quantity]': 1,
        'subscription_data[metadata][workspaceId]': row.id,
        allow_promotion_codes: true,
        success_url: `${ctx.appUrl}/settings/billing?checkout=done`,
        cancel_url: `${ctx.appUrl}/settings/billing`,
      });
      return { url: session.url };
    },

    /** Stripe's customer portal: change plan, card, invoices, cancel. */
    async portal(actor: Actor) {
      requireOwner(actor);
      const row = await workspace(actor.workspaceId);
      if (!row.stripeCustomerId) throw badRequest('There is no billing account yet: choose a plan first');
      const session = await call<{ url: string }>('/billing_portal/sessions', { customer: row.stripeCustomerId, return_url: `${ctx.appUrl}/settings/billing` });
      return { url: session.url };
    },

    /** POST /billing/stripe: subscription changes from Stripe. */
    async handleWebhook(body: string, signature: string | undefined) {
      if (!stripe) throw badRequest('Billing is not set up on this server');
      if (!verifyStripeSignature(body, signature, stripe.webhookSecret)) throw unauthorized('Bad Stripe signature');
      const event = JSON.parse(body) as { type: string; data: { object: Record<string, unknown> } };
      const obj = event.data.object;
      if (event.type === 'checkout.session.completed' && obj.mode === 'subscription' && typeof obj.subscription === 'string') {
        // The session only names the subscription: read it to learn the price.
        if (typeof obj.client_reference_id === 'string' && typeof obj.customer === 'string') {
          await db.update(ws).set({ stripeCustomerId: obj.customer }).where(eq(ws.id, obj.client_reference_id));
        }
        await applySubscription(await call<StripeSubscription>(`/subscriptions/${obj.subscription}`, {}, 'GET'));
      } else if (event.type.startsWith('customer.subscription.')) {
        await applySubscription(obj as unknown as StripeSubscription);
      }
      return { received: true };
    },
  };
}
