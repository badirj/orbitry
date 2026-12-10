import { createHash } from 'node:crypto';
import { tables } from '@orbitry/db';
import { eq, lt } from 'drizzle-orm';
import { actorRef, type Actor } from '../actor';
import type { CoreContext } from '../context';
import { AppError } from '../errors';
import { newId } from '../ids';

const TTL_MS = 24 * 3600_000;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

/**
 * Idempotency-Key support for writes: the first request runs, retries with the same key get the
 * same response, a different request with a used key is refused, and a retry while the first is
 * still running gets 409.
 */
export function idempotencyService(ctx: CoreContext) {
  const { db } = ctx;
  const t = tables.idempotencyKeys;

  return {
    async begin(actor: Actor, key: string, request: { method: string; path: string; body: string }): Promise<{ kind: 'new'; id: string } | { kind: 'replay'; status: number; body: string }> {
      if (!/^[\x21-\x7e]{8,200}$/.test(key)) throw new AppError('bad_request', 'Idempotency-Key must be 8-200 printable characters');
      const keyHash = sha(`${actor.workspaceId}:${actorRef(actor).actorId}:${key}`);
      const fingerprint = sha(`${request.method} ${request.path} ${sha(request.body)}`);
      const [row] = await db.insert(t).values({ id: newId('idk'), workspaceId: actor.workspaceId, keyHash, fingerprint }).onConflictDoNothing().returning();
      if (row) return { kind: 'new' as const, id: row.id };
      const [old] = await db.select().from(t).where(eq(t.keyHash, keyHash));
      if (!old || old.createdAt.getTime() < Date.now() - TTL_MS) {
        // Expired: forget it and run again.
        await db.delete(t).where(eq(t.keyHash, keyHash));
        return this.begin(actor, key, request);
      }
      if (old.fingerprint !== fingerprint) throw new AppError('conflict', 'Idempotency-Key was already used for a different request');
      if (old.status === null) throw new AppError('conflict', 'A request with this Idempotency-Key is still running');
      return { kind: 'replay' as const, status: old.status, body: old.body ?? '' };
    },

    async finish(id: string, status: number, body: string) {
      // Only remember outcomes worth replaying; let 5xx and 409/429 be retried for real.
      if (status >= 500 || status === 409 || status === 429) await db.delete(t).where(eq(t.id, id));
      else await db.update(t).set({ status, body: body.slice(0, 1_000_000) }).where(eq(t.id, id));
    },

    async purge() {
      await db.delete(t).where(lt(t.createdAt, new Date(Date.now() - TTL_MS)));
    },
  };
}
