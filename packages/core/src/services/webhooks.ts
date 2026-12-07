import { ConnectorError } from '@orbitry/connector-sdk';
import { tables, type Database } from '@orbitry/db';
import { eq } from 'drizzle-orm';
import type { CoreContext } from '../context';
import { AppError, notFound } from '../errors';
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
  };
}
