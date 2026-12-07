import { tables } from '@orbitry/db';
import { desc, eq } from 'drizzle-orm';
import { actorRef, requireScope, type Actor } from '../actor';
import type { CoreContext } from '../context';
import { newId } from '../ids';

export function auditService(ctx: CoreContext) {
  return {
    async record(
      actor: Actor,
      action: string,
      target?: { type: string; id: string },
      data?: Record<string, unknown>,
    ): Promise<void> {
      await ctx.db.insert(tables.auditLog).values({
        id: newId('aud'),
        workspaceId: actor.workspaceId,
        ...actorRef(actor),
        action,
        targetType: target?.type ?? null,
        targetId: target?.id ?? null,
        data: data ?? null,
      });
    },

    async list(actor: Actor, limit = 50) {
      requireScope(actor, 'audit:read');
      return ctx.db
        .select()
        .from(tables.auditLog)
        .where(eq(tables.auditLog.workspaceId, actor.workspaceId))
        .orderBy(desc(tables.auditLog.createdAt))
        .limit(Math.min(Math.max(limit, 1), 500));
    },
  };
}
