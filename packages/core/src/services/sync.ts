import { utcDay, type CampaignRecord, type DateRange, type ReviewRecord } from '@orbitry/connector-sdk';
import { tables } from '@orbitry/db';
import { and, eq, isNull, lt, or } from 'drizzle-orm';
import { requireScope, type Actor } from '../actor';
import type { CoreContext } from '../context';
import { AppError, badRequest } from '../errors';
import { auditService } from './audit';
import { connectionsService } from './connections';
import { newId } from '../ids';
import { addDays, writeMetricPoints } from './metrics';
import { sql } from 'drizzle-orm';

type ConnectionRow = typeof tables.connections.$inferSelect;

export function syncService(ctx: CoreContext) {
  const { db } = ctx;
  const audit = auditService(ctx);
  const connections = connectionsService(ctx);

  async function upsertReviews(row: ConnectionRow, provider: string, list: ReviewRecord[]) {
    const r = tables.reviews;
    for (let i = 0; i < list.length; i += 500) {
      await db
        .insert(r)
        .values(
          list.slice(i, i + 500).map((x) => ({
            id: newId('rev'),
            workspaceId: row.workspaceId,
            appId: row.appId!,
            connectionId: row.id,
            provider,
            externalId: x.externalId,
            rating: Math.round(x.rating),
            title: x.title ?? null,
            body: x.body,
            author: x.author ?? null,
            territory: x.territory ?? null,
            language: x.language ?? null,
            appVersion: x.appVersion ?? null,
            reviewedAt: new Date(x.createdAt),
            replyBody: x.reply?.body ?? null,
            repliedAt: x.reply ? new Date(x.reply.updatedAt ?? x.createdAt) : null,
          })),
        )
        .onConflictDoUpdate({
          target: [r.connectionId, r.externalId],
          set: {
            rating: sql`excluded.rating`,
            title: sql`excluded.title`,
            body: sql`excluded.body`,
            appVersion: sql`excluded.app_version`,
            reviewedAt: sql`excluded.reviewed_at`,
            replyBody: sql`excluded.reply_body`,
            repliedAt: sql`excluded.replied_at`,
            syncedAt: new Date(),
          },
        });
    }
  }

  async function upsertCampaigns(row: ConnectionRow, provider: string, list: CampaignRecord[]) {
    const c = tables.campaigns;
    for (let i = 0; i < list.length; i += 500) {
      await db
        .insert(c)
        .values(
          list.slice(i, i + 500).map((x) => ({
            id: newId('cmp'),
            workspaceId: row.workspaceId,
            appId: row.appId!,
            connectionId: row.id,
            provider,
            externalId: x.externalId,
            name: x.name,
            status: x.status,
            rawStatus: x.rawStatus ?? null,
            objective: x.objective ?? null,
            dailyBudget: x.dailyBudget ?? null,
            lifetimeBudget: x.lifetimeBudget ?? null,
            platformUpdatedAt: x.updatedAt ?? null,
          })),
        )
        .onConflictDoUpdate({
          target: [c.connectionId, c.externalId],
          set: {
            name: sql`excluded.name`,
            status: sql`excluded.status`,
            rawStatus: sql`excluded.raw_status`,
            objective: sql`excluded.objective`,
            dailyBudget: sql`excluded.daily_budget`,
            lifetimeBudget: sql`excluded.lifetime_budget`,
            platformUpdatedAt: sql`excluded.platform_updated_at`,
            syncedAt: sql`now()`,
          },
        });
    }
  }

  async function syncRow(actor: Actor, row: ConnectionRow, range?: DateRange) {
    const connector = connections.connectorOf(row.provider);
    if (!connector.sync) throw badRequest(`${connector.name} does not support pulling data; it uses webhooks`);
    if (!row.appId) throw badRequest('Workspace-level sync is not supported yet');

    const to = range?.to ?? utcDay(Date.now());
    const lookback = connector.lookbackDays ?? 3;
    const days = row.lastSyncedAt ? lookback : (connector.backfillDays ?? lookback);
    const from = range?.from ?? addDays(to, -(days - 1));
    const startedAt = Date.now();
    try {
      const credentials = connector.credentialsSchema.parse(ctx.box.decryptJson(row.credentialsEnc));
      const config = connector.configSchema.parse(row.config);
      const result = await connector.sync({
        credentials,
        config,
        range: { from, to },
        fetch: ctx.connectorFetch,
        logger: ctx.logger,
      });
      const written = await writeMetricPoints(db, row.workspaceId, row.appId, connector.id, result.metrics);
      if (result.campaigns?.length) await upsertCampaigns(row, connector.id, result.campaigns);
      if (result.reviews?.length) await upsertReviews(row, connector.id, result.reviews);
      await db
        .update(tables.connections)
        .set({ status: 'active', lastSyncedAt: new Date(), lastError: null })
        .where(eq(tables.connections.id, row.id));
      await audit.record(actor, 'connection.synced', { type: 'connection', id: row.id }, { from, to, written });
      return { connectionId: row.id, from, to, written, ms: Date.now() - startedAt };
    } catch (err) {
      const message = (err as Error).message.slice(0, 1000);
      await db
        .update(tables.connections)
        .set({ status: 'error', lastError: message, lastSyncedAt: new Date() })
        .where(eq(tables.connections.id, row.id));
      ctx.logger.error('sync failed', { connectionId: row.id, provider: row.provider, error: message });
      throw err instanceof AppError ? err : new AppError('upstream_error', `Sync failed: ${message}`);
    }
  }

  return {
    async run(actor: Actor, connectionId: string, range?: DateRange) {
      requireScope(actor, 'sync:run');
      const row = await connections.getRow(actor, connectionId);
      return syncRow(actor, row, range);
    },

    /** Called by the scheduler: sync every pull-capable connection not synced within `intervalMinutes`. */
    async runDue(intervalMinutes: number) {
      const cutoff = new Date(Date.now() - intervalMinutes * 60_000);
      const due = await db
        .select()
        .from(tables.connections)
        .where(
          and(
            or(eq(tables.connections.status, 'active'), eq(tables.connections.status, 'error')),
            or(isNull(tables.connections.lastSyncedAt), lt(tables.connections.lastSyncedAt, cutoff)),
          ),
        );
      const results: { connectionId: string; ok: boolean; error?: string }[] = [];
      for (const row of due) {
        const connector = ctx.registry.get(row.provider);
        if (!connector?.sync || !row.appId) continue;
        const min = connector.minSyncIntervalMinutes ?? 0;
        if (row.lastSyncedAt && Date.now() - row.lastSyncedAt.getTime() < min * 60_000) continue;
        try {
          await syncRow({ type: 'system', workspaceId: row.workspaceId }, row);
          results.push({ connectionId: row.id, ok: true });
        } catch (err) {
          results.push({ connectionId: row.id, ok: false, error: (err as Error).message });
        }
      }
      return results;
    },
  };
}
