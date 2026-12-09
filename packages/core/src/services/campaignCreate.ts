import { tables } from '@orbitry/db';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { canAccessApp } from '../actor';
import type { CoreContext } from '../context';
import { badRequest, notFound } from '../errors';
import { decideNewCampaign } from '../guardrails';
import { newId } from '../ids';
import { loadConnection, type ActionHandler } from './actions';
import { contentService, toPublishAsset } from './content';
import { settingsService } from './settings';

export const createCampaignInput = z.object({
  connectionId: z.string(),
  name: z.string().trim().min(3).max(200),
  platform: z.enum(['ios', 'android']),
  /** Defaults to the app's store page (from its App Store id / package name). */
  storeUrl: z.url().optional(),
  countries: z
    .array(z.string().regex(/^[A-Za-z]{2}$/).transform((c) => c.toUpperCase()))
    .min(1)
    .max(50),
  dailyBudgetUsd: z.number().positive().max(1_000_000),
  assetId: z.string(),
  primaryText: z.string().trim().min(1).max(2000),
  headline: z.string().trim().max(100).optional(),
  options: z.record(z.string(), z.unknown()).default({}),
});

export function storeUrlOf(app: { iosAppStoreId: string | null; androidPackage: string | null }, platform: 'ios' | 'android') {
  if (platform === 'ios' && app.iosAppStoreId) return `https://apps.apple.com/app/id${app.iosAppStoreId.replace(/^id/, '')}`;
  if (platform === 'android' && app.androidPackage) return `https://play.google.com/store/apps/details?id=${app.androidPackage}`;
  return null;
}

/** campaign.create: a paused app-install campaign with one ad, from a library asset. */
export function campaignCreateHandlers(ctx: CoreContext): ActionHandler[] {
  const settings = settingsService(ctx);
  const content = contentService(ctx);
  return [
    {
      kind: 'campaign.create',
      scope: 'campaigns:write',
      background: true,
      async prepare(actor, raw, requester) {
        const p = createCampaignInput.parse(raw);
        const [con] = await ctx.db
          .select()
          .from(tables.connections)
          .where(and(eq(tables.connections.id, p.connectionId), eq(tables.connections.workspaceId, actor.workspaceId)));
        if (!con || !con.appId || !canAccessApp(actor, con.appId)) throw notFound('Connection');
        const connector = ctx.registry.get(con.provider);
        const create = connector?.campaignActions?.createCampaign;
        if (!create) throw badRequest(`${connector?.name ?? con.provider} cannot create campaigns yet`);
        const options = connector!.campaignActions!.createOptionsSchema?.parse(p.options) ?? p.options;
        const [app] = await ctx.db.select().from(tables.apps).where(eq(tables.apps.id, con.appId));
        const storeUrl = p.storeUrl ?? (app ? storeUrlOf(app, p.platform) : null);
        if (!storeUrl) throw badRequest(`Set the app's ${p.platform === 'ios' ? 'App Store id' : 'package name'} or pass storeUrl`);
        const [asset] = await ctx.db
          .select()
          .from(tables.assets)
          .where(and(eq(tables.assets.id, p.assetId), eq(tables.assets.workspaceId, actor.workspaceId)));
        if (!asset) throw notFound('Asset');
        const decision = decideNewCampaign(await settings.guardrails(actor.workspaceId), requester, p.dailyBudgetUsd);
        return {
          appId: con.appId,
          connectionId: con.id,
          targetType: 'connection',
          targetId: con.id,
          params: { ...p, storeUrl, options },
          diff: {
            campaign: [null, p.name],
            dailyBudgetUsd: [null, p.dailyBudgetUsd],
            countries: [null, p.countries.join(', ')],
            creative: [null, asset.name],
          },
          decision,
          summary: `Create paused ${connector!.name} campaign "${p.name}" in ${p.countries.join(', ')} at $${p.dailyBudgetUsd}/day`,
        };
      },
      async execute(req) {
        const p = createCampaignInput.parse(req.params);
        const { row: con, connector, actionCtx } = await loadConnection(ctx, p.connectionId);
        const [asset] = await ctx.db.select().from(tables.assets).where(eq(tables.assets.id, p.assetId));
        if (!asset) throw notFound('Asset');
        const res = await connector.campaignActions!.createCampaign!(actionCtx, {
          name: p.name,
          platform: p.platform,
          storeUrl: p.storeUrl!,
          countries: p.countries,
          dailyBudgetUsd: p.dailyBudgetUsd,
          creative: { asset: toPublishAsset(ctx, asset, content.signedUrl(asset)), primaryText: p.primaryText, headline: p.headline },
          options: p.options,
        });
        const c = tables.campaigns;
        const [row] = await ctx.db
          .insert(c)
          .values({
            id: newId('cmp'),
            workspaceId: con.workspaceId,
            appId: con.appId!,
            connectionId: con.id,
            provider: con.provider,
            externalId: res.campaign.externalId,
            name: res.campaign.name,
            status: res.campaign.status,
            rawStatus: res.campaign.rawStatus ?? null,
            objective: res.campaign.objective ?? null,
            dailyBudget: res.campaign.dailyBudget ?? null,
          })
          .onConflictDoUpdate({ target: [c.connectionId, c.externalId], set: { name: sql`excluded.name`, syncedAt: new Date() } })
          .returning();
        return { campaignId: row!.id, externalId: res.campaign.externalId, created: res.created };
      },
    },
  ];
}
