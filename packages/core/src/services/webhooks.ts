import { ConnectorError } from '@orbitry/connector-sdk';
import { tables, type Database } from '@orbitry/db';
import { eq } from 'drizzle-orm';
import { canAccessApp, requireScope, type Actor } from '../actor';
import type { CoreContext } from '../context';
import { AppError, badRequest, notFound } from '../errors';
import { newId } from '../ids';
import { writeMetricPoints } from './metrics';

export function webhooksService(ctx: CoreContext) {
  const { db } = ctx;

  return {
    /** Public endpoint: authenticity is checked by the connector (shared secret / signature). */
    async handle(connectionId: string, headers: Record<string, string>, rawBody: string) {
      const [row] = await db.select().from(tables.connections).where(eq(tables.connections.id, connectionId));
      const connector = row ? ctx.registry.get(row.provider) : undefined;
      if (!row || !connector?.handleWebhook || row.status === 'paused') throw notFound('Webhook');

      const credentials = connector.credentialsSchema.parse(ctx.box.decryptJson(row.credentialsEnc));
      const config = connector.configSchema.parse(row.config);

      let events;
      try {
        events = await connector.handleWebhook({
          credentials,
          config,
          request: { headers, rawBody },
          logger: ctx.logger,
        });
      } catch (err) {
        if (err instanceof ConnectorError) {
          throw new AppError(err.status === 401 ? 'unauthorized' : 'bad_request', err.message);
        }
        throw err;
      }

      let accepted = 0;
      let duplicates = 0;
      for (const e of events) {
        await db.transaction(async (tx) => {
          const inserted = await tx
            .insert(tables.rawEvents)
            .values({
              id: newId('evt'),
              connectionId: row.id,
              externalId: e.externalId,
              type: e.type,
              occurredAt: e.occurredAt,
              payload: e.payload,
            })
            .onConflictDoNothing()
            .returning({ id: tables.rawEvents.id });
          if (!inserted.length) {
            duplicates++;
            return;
          }
          accepted++;
          if (row.appId && e.metrics.length) {
            await writeMetricPoints(tx as unknown as Database, row.workspaceId, row.appId, connector.id, e.metrics);
          }
        });
      }
      return { accepted, duplicates };
    },

    /**
     * A signed-in user uploads a CSV to a Custom source: same parser and dedup as its webhook,
     * with the stored token standing in for the Authorization header.
     */
    async importFile(actor: Actor, connectionId: string, text: string) {
      requireScope(actor, 'connections:write');
      const [row] = await db.select().from(tables.connections).where(eq(tables.connections.id, connectionId));
      if (!row || row.workspaceId !== actor.workspaceId || (row.appId && !canAccessApp(actor, row.appId))) throw notFound('Connection');
      if (row.provider !== 'custom') throw badRequest('Only Custom sources take file uploads');
      const { token } = ctx.box.decryptJson(row.credentialsEnc) as { token: string };
      const res = await this.handle(connectionId, { authorization: `Bearer ${token}`, 'content-type': 'text/csv' }, text);
      await db.update(tables.connections).set({ lastSyncedAt: new Date(), lastError: null }).where(eq(tables.connections.id, connectionId));
      return res;
    },
  };
}
