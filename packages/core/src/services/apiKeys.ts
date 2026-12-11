import { tables } from '@orbitry/db';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { SCOPES, requireUser, type Actor, type Scope } from '../actor';
import type { CoreContext } from '../context';
import { sha256 } from '../crypto';
import { badRequest, forbidden, notFound } from '../errors';
import { newId, randomString } from '../ids';
import { auditService } from './audit';

export const API_KEY_PREFIX = 'orb_';

export const apiKeyInput = z.object({
  name: z.string().trim().min(1).max(100),
  scopes: z.array(z.enum(SCOPES)).min(1),
  appIds: z.array(z.string()).min(1).nullish(),
  expiresInDays: z.number().int().min(1).max(3650).nullish(),
});

export function apiKeysService(ctx: CoreContext) {
  const { db } = ctx;
  const audit = auditService(ctx);

  return {
    /** Returns the raw key exactly once. Only its hash is stored. */
    async create(actor: Actor, raw: unknown) {
      const user = requireUser(actor);
      if (user.role === 'member') throw forbidden('Only owners and admins can create API keys');
      const input = apiKeyInput.parse(raw);

      if (input.appIds) {
        const apps = await db
          .select({ id: tables.apps.id })
          .from(tables.apps)
          .where(eq(tables.apps.workspaceId, actor.workspaceId));
        const known = new Set(apps.map((a) => a.id));
        const missing = input.appIds.filter((id) => !known.has(id));
        if (missing.length) throw badRequest(`Unknown app ids: ${missing.join(', ')}`);
      }

      const key = `${API_KEY_PREFIX}${randomString(40)}`;
      const id = newId('key');
      const [row] = await db
        .insert(tables.apiKeys)
        .values({
          id,
          workspaceId: actor.workspaceId,
          name: input.name,
          prefix: key.slice(0, 10),
          keyHash: sha256(key),
          scopes: input.scopes,
          appIds: input.appIds ?? null,
          createdBy: user.userId,
          expiresAt: input.expiresInDays ? new Date(Date.now() + input.expiresInDays * 86_400_000) : null,
        })
        .returning();
      await audit.record(actor, 'api_key.created', { type: 'api_key', id }, { name: input.name, scopes: input.scopes });
      const { keyHash: _hash, ...safe } = row!;
      return { ...safe, key };
    },

    async list(actor: Actor) {
      requireUser(actor);
      const rows = await db
        .select()
        .from(tables.apiKeys)
        .where(and(eq(tables.apiKeys.workspaceId, actor.workspaceId), isNull(tables.apiKeys.revokedAt)))
        .orderBy(tables.apiKeys.createdAt);
      return rows.map(({ keyHash: _hash, ...safe }) => safe);
    },

    async revoke(actor: Actor, keyId: string) {
      const user = requireUser(actor);
      if (user.role === 'member') throw forbidden('Only owners and admins can revoke API keys');
      const res = await db
        .update(tables.apiKeys)
        .set({ revokedAt: new Date() })
        .where(and(eq(tables.apiKeys.id, keyId), eq(tables.apiKeys.workspaceId, actor.workspaceId)))
        .returning({ id: tables.apiKeys.id });
      if (!res.length) throw notFound('API key');
      await audit.record(actor, 'api_key.revoked', { type: 'api_key', id: keyId });
    },

    /** Bearer token -> actor, or null when the key is unknown, revoked or expired. */
    /** What an MCP client did with a key: its initialize handshake, or a tool call. Best effort. */
    async recordMcp(keyId: string, event: { client?: string; tool?: string }) {
      await db
        .update(tables.apiKeys)
        .set({
          mcpLastAt: new Date(),
          ...(event.client ? { mcpClient: event.client.slice(0, 120) } : {}),
          ...(event.tool ? { lastTool: event.tool.slice(0, 80), mcpCalls: sql`${tables.apiKeys.mcpCalls} + 1` } : {}),
        })
        .where(eq(tables.apiKeys.id, keyId));
    },

    async authenticate(rawKey: string): Promise<(Actor & { type: 'api_key' }) | null> {
      if (!rawKey.startsWith(API_KEY_PREFIX)) return null;
      const [row] = await db.select().from(tables.apiKeys).where(eq(tables.apiKeys.keyHash, sha256(rawKey)));
      if (!row || row.revokedAt || (row.expiresAt && row.expiresAt < new Date())) return null;
      // Best effort, at most once a minute.
      if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 60_000) {
        await db.update(tables.apiKeys).set({ lastUsedAt: new Date() }).where(eq(tables.apiKeys.id, row.id));
      }
      return {
        type: 'api_key',
        keyId: row.id,
        workspaceId: row.workspaceId,
        scopes: row.scopes.filter((s): s is Scope => (SCOPES as readonly string[]).includes(s)),
        appIds: row.appIds,
      };
    },
  };
}
