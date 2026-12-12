import type { AnyConnector } from '@orbitry/connector-sdk';
import { tables } from '@orbitry/db';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { canAccessApp, requireScope, type Actor } from '../actor';
import type { CoreContext } from '../context';
import { AppError, badRequest, notFound } from '../errors';
import { newId } from '../ids';
import { auditService } from './audit';
import { assertWithinPlan } from '../plans';
import { connectorSource } from '@orbitry/registry';

export const connectionInput = z.object({
  provider: z.string().min(1),
  name: z.string().trim().min(1).max(100).optional(),
  appId: z.string().nullish(),
  credentials: z.record(z.string(), z.unknown()),
  config: z.record(z.string(), z.unknown()).default({}),
  /** Call the platform to validate credentials before saving. */
  test: z.boolean().default(true),
});

export const connectionPatch = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  status: z.enum(['active', 'paused']).optional(),
  credentials: z.record(z.string(), z.unknown()).optional(),
  config: z.record(z.string(), z.unknown()).optional(),
  test: z.boolean().default(true),
});

type ConnectionRow = typeof tables.connections.$inferSelect;

export function connectorInfo(c: AnyConnector) {
  return {
    id: c.id,
    name: c.name,
    description: c.description,
    category: c.category ?? 'other',
    author: c.author ?? null,
    version: c.version ?? null,
    source: connectorSource(c),
    docsUrl: c.docsUrl ?? null,
    capabilities: c.capabilities,
    scope: c.scope,
    supportsSync: Boolean(c.sync),
    supportsWebhooks: Boolean(c.handleWebhook),
    supportsPublishing: Boolean(c.publisher),
    publishMedia: c.publisher?.media ?? [],
    campaignActions: Object.entries(c.campaignActions ?? {})
      .filter(([, v]) => typeof v === 'function')
      .map(([k]) => k),
    campaignCreateOptions: c.campaignActions?.createOptionsSchema
      ? z.toJSONSchema(c.campaignActions.createOptionsSchema, { io: 'input' })
      : null,
    supportsReviewReplies: Boolean(c.reviewActions),
    supportsAdLibrary: Boolean(c.adLibrary),
    credentialsSchema: z.toJSONSchema(c.credentialsSchema, { io: 'input' }),
    configSchema: z.toJSONSchema(c.configSchema, { io: 'input' }),
  };
}

export function connectionsService(ctx: CoreContext) {
  const { db, registry } = ctx;
  const audit = auditService(ctx);

  function connectorOf(provider: string): AnyConnector {
    const c = registry.get(provider);
    if (!c) throw badRequest(`Unknown connector: ${provider}`);
    return c;
  }

  function present(row: ConnectionRow) {
    const { credentialsEnc: _secret, ...safe } = row;
    const connector = registry.get(row.provider);
    return {
      ...safe,
      webhookUrl: connector?.handleWebhook ? `${ctx.publicUrl.replace(/\/$/, '')}/webhooks/${row.id}` : null,
    };
  }

  async function getRow(actor: Actor, id: string): Promise<ConnectionRow> {
    requireScope(actor, 'connections:read');
    const [row] = await db
      .select()
      .from(tables.connections)
      .where(and(eq(tables.connections.id, id), eq(tables.connections.workspaceId, actor.workspaceId)));
    if (!row || (row.appId && !canAccessApp(actor, row.appId))) throw notFound('Connection');
    return row;
  }

  return {
    connectorOf,
    getRow,

    catalog() {
      return [...registry.values()].map(connectorInfo);
    },

    async list(actor: Actor) {
      requireScope(actor, 'connections:read');
      const rows = await db
        .select()
        .from(tables.connections)
        .where(eq(tables.connections.workspaceId, actor.workspaceId))
        .orderBy(desc(tables.connections.createdAt));
      return rows.filter((r) => !r.appId || canAccessApp(actor, r.appId)).map(present);
    },

    async get(actor: Actor, id: string) {
      return present(await getRow(actor, id));
    },

    async create(actor: Actor, raw: unknown) {
      requireScope(actor, 'connections:write');
      const input = connectionInput.parse(raw);
      const connector = connectorOf(input.provider);
      if (input.provider !== 'sandbox') await assertWithinPlan(ctx, actor.workspaceId, 'connections');

      if (connector.scope === 'app' && !input.appId) throw badRequest(`${connector.name} connections need an appId`);
      if (input.appId) {
        const [app] = await db
          .select({ id: tables.apps.id })
          .from(tables.apps)
          .where(and(eq(tables.apps.id, input.appId), eq(tables.apps.workspaceId, actor.workspaceId)));
        if (!app || !canAccessApp(actor, app.id)) throw notFound('App');
      }

      const credentials = connector.credentialsSchema.safeParse(input.credentials);
      if (!credentials.success) throw badRequest('Invalid credentials', z.treeifyError(credentials.error));
      const config = connector.configSchema.safeParse(input.config);
      if (!config.success) throw badRequest('Invalid config', z.treeifyError(config.error));

      if (input.test && connector.testConnection) {
        try {
          await connector.testConnection({
            credentials: credentials.data,
            config: config.data,
            fetch: ctx.connectorFetch,
            logger: ctx.logger,
          });
        } catch (err) {
          throw new AppError('upstream_error', `Could not connect to ${connector.name}: ${(err as Error).message}`);
        }
      }

      const [row] = await db
        .insert(tables.connections)
        .values({
          id: newId('con'),
          workspaceId: actor.workspaceId,
          appId: input.appId ?? null,
          provider: connector.id,
          name: input.name ?? connector.name,
          credentialsEnc: ctx.box.encryptJson(credentials.data),
          config: config.data as Record<string, unknown>,
        })
        .returning();
      await audit.record(actor, 'connection.created', { type: 'connection', id: row!.id }, { provider: connector.id });
      return present(row!);
    },

    /**
     * Rotate credentials (merged into the stored ones), change config, rename, pause or resume.
     * New credentials are validated against the platform unless `test` is false.
     */
    async update(actor: Actor, id: string, raw: unknown) {
      requireScope(actor, 'connections:write');
      const input = connectionPatch.parse(raw);
      const row = await getRow(actor, id);
      const connector = connectorOf(row.provider);
      const set: Partial<ConnectionRow> = {};
      if (input.name) set.name = input.name;
      if (input.status) set.status = input.status;

      const credsChanged = input.credentials !== undefined;
      const configChanged = input.config !== undefined;
      if (credsChanged || configChanged) {
        const merged = { ...(ctx.box.decryptJson(row.credentialsEnc) as object), ...(input.credentials ?? {}) };
        const credentials = connector.credentialsSchema.safeParse(merged);
        if (!credentials.success) throw badRequest('Invalid credentials', z.treeifyError(credentials.error));
        const config = connector.configSchema.safeParse({ ...row.config, ...(input.config ?? {}) });
        if (!config.success) throw badRequest('Invalid config', z.treeifyError(config.error));
        if (input.test && connector.testConnection) {
          try {
            await connector.testConnection({ credentials: credentials.data, config: config.data, fetch: ctx.connectorFetch, logger: ctx.logger });
          } catch (err) {
            throw new AppError('upstream_error', `Could not connect to ${connector.name}: ${(err as Error).message}`);
          }
        }
        set.credentialsEnc = ctx.box.encryptJson(credentials.data);
        set.config = config.data as Record<string, unknown>;
        // Fresh credentials clear the previous failure.
        if (!input.status && row.status === 'error') set.status = 'active';
        set.lastError = null;
      }
      const [updated] = await db.update(tables.connections).set(set).where(eq(tables.connections.id, row.id)).returning();
      await audit.record(actor, 'connection.updated', { type: 'connection', id }, {
        name: input.name,
        status: input.status,
        credentialsRotated: credsChanged,
        configKeys: input.config ? Object.keys(input.config) : undefined,
      });
      return present(updated!);
    },

    async remove(actor: Actor, id: string) {
      requireScope(actor, 'connections:write');
      const row = await getRow(actor, id);
      await db.delete(tables.connections).where(eq(tables.connections.id, row.id));
      await audit.record(actor, 'connection.deleted', { type: 'connection', id }, { provider: row.provider });
    },
  };
}
