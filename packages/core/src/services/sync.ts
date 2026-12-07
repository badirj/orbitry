import { utcDay, type DateRange } from '@orbitry/connector-sdk';
import { tables } from '@orbitry/db';
import { and, eq, isNull, lt, or } from 'drizzle-orm';
import { requireScope, type Actor } from '../actor';
import type { CoreContext } from '../context';
import { AppError, badRequest } from '../errors';
import { auditService } from './audit';
import { connectionsService } from './connections';
import { addDays, writeMetricPoints } from './metrics';

type ConnectionRow = typeof tables.connections.$inferSelect;

export function syncService(ctx: CoreContext) {
  const { db } = ctx;
  const audit = auditService(ctx);
  const connections = connectionsService(ctx);

  async function syncRow(actor: Actor, row: ConnectionRow, range?: DateRange) {
    const connector = connections.connectorOf(row.provider);
    if (!connector.sync) throw badRequest(`${connector.name} does not support pulling data; it uses webhooks`);
    if (!row.appId) throw badRequest('Workspace-level sync is not supported yet');

    const to = range?.to ?? utcDay(Date.now());
    const from = range?.from ?? addDays(to, -2);
    const startedAt = Date.now();
    try {
      const credentials = connector.credentialsSchema.parse(ctx.box.decryptJson(row.credentialsEnc));
      const config = connector.configSchema.parse(row.config);
      const result = await connector.sync({
        credentials,
        config,
        range: { from, to },
        fetch: ctx.fetch,
        logger: ctx.logger,
      });
      const written = await writeMetricPoints(db, row.workspaceId, row.appId, connector.id, result.metrics);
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
        if (!ctx.registry.get(row.provider)?.sync || !row.appId) continue;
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
