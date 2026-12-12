import { tables } from '@orbitry/db';
import { and, count, eq, gt, ne } from 'drizzle-orm';
import { z } from 'zod';
import type { Actor, Role } from '../actor';
import type { CoreContext } from '../context';
import { hashPassword, sha256, verifyPassword } from '../crypto';
import { badRequest, conflict, forbidden, unauthorized } from '../errors';
import { newId, randomString } from '../ids';

const SESSION_DAYS = 30;

export const signupInput = z.object({
  email: z.email().transform((s) => s.toLowerCase()),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  name: z.string().trim().min(1).max(100).optional(),
  workspaceName: z.string().trim().min(1).max(100).default('My workspace'),
});

export const loginInput = z.object({
  email: z.email().transform((s) => s.toLowerCase()),
  password: z.string().min(1),
});

export interface SessionInfo {
  user: { id: string; email: string; name: string | null };
  workspaces: { id: string; name: string; role: Role }[];
  actor: Actor & { type: 'user' };
}

export const DEMO_EMAIL = 'demo@example.com';

export function authService(ctx: CoreContext) {
  const { db } = ctx;

  async function createSession(userId: string) {
    const token = `orbs_${randomString(40)}`;
    const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
    await db.insert(tables.sessions).values({ id: sha256(token), userId, expiresAt });
    return { token, expiresAt };
  }

  return {
    createSession,

    async signup(raw: unknown) {
      const input = signupInput.parse(raw);
      const [{ n } = { n: 0 }] = await db.select({ n: count() }).from(tables.users);
      if (n > 0 && !ctx.allowSignup) throw forbidden('Sign-ups are closed on this instance');

      const existing = await db.select({ id: tables.users.id }).from(tables.users).where(eq(tables.users.email, input.email));
      if (existing.length) throw conflict('An account with this email already exists');

      const userId = newId('usr');
      const workspaceId = newId('ws');
      await db.transaction(async (tx) => {
        await tx.insert(tables.users).values({
          id: userId,
          email: input.email,
          name: input.name ?? null,
          passwordHash: await hashPassword(input.password),
        });
        await tx.insert(tables.workspaces).values({ id: workspaceId, name: input.workspaceName });
        await tx.insert(tables.memberships).values({ workspaceId, userId, role: 'owner' });
      });
      return { userId, workspaceId, ...(await createSession(userId)) };
    },

    async login(raw: unknown) {
      const input = loginInput.parse(raw);
      const [user] = await db.select().from(tables.users).where(eq(tables.users.email, input.email));
      // Hash anyway to keep timing similar for unknown emails.
      const ok = user
        ? await verifyPassword(input.password, user.passwordHash)
        : (await hashPassword(input.password), false);
      if (!user || !ok) throw unauthorized('Wrong email or password');
      return { userId: user.id, ...(await createSession(user.id)) };
    },

    /** Sign in as the demo user, creating it (and its workspace) on first use. Only when demoLogin is on. */
    async demo() {
      if (!ctx.demoLogin) throw forbidden('Demo sign-in is off on this instance');
      let [user] = await db.select().from(tables.users).where(eq(tables.users.email, DEMO_EMAIL));
      if (!user) {
        const userId = newId('usr');
        const workspaceId = newId('ws');
        await db.transaction(async (tx) => {
          // A random password nobody knows: the demo account can only be entered through this button.
          await tx.insert(tables.users).values({ id: userId, email: DEMO_EMAIL, name: 'Demo', passwordHash: await hashPassword(randomString(32)) });
          await tx.insert(tables.workspaces).values({ id: workspaceId, name: 'Demo Studio' });
          await tx.insert(tables.memberships).values({ workspaceId, userId, role: 'owner' });
        });
        [user] = await db.select().from(tables.users).where(eq(tables.users.id, userId));
      }
      return { userId: user!.id, ...(await createSession(user!.id)) };
    },

    async logout(token: string) {
      await db.delete(tables.sessions).where(eq(tables.sessions.id, sha256(token)));
    },

    async updateProfile(userId: string, raw: unknown) {
      const input = z.object({ name: z.string().trim().min(1).max(100) }).parse(raw);
      await db.update(tables.users).set({ name: input.name }).where(eq(tables.users.id, userId));
      return { name: input.name };
    },

    /** Change the password and sign out every other session of this user. */
    async changePassword(userId: string, currentToken: string, raw: unknown) {
      const input = z
        .object({ current: z.string().min(1), next: z.string().min(8, 'The new password must be at least 8 characters') })
        .parse(raw);
      const [user] = await db.select().from(tables.users).where(eq(tables.users.id, userId));
      if (!user) throw unauthorized('Sign in again');
      if (user.email === DEMO_EMAIL) throw forbidden('The demo account has no password to change');
      if (!(await verifyPassword(input.current, user.passwordHash))) throw badRequest('The current password is wrong');
      await db.update(tables.users).set({ passwordHash: await hashPassword(input.next) }).where(eq(tables.users.id, userId));
      await db.delete(tables.sessions).where(and(eq(tables.sessions.userId, userId), ne(tables.sessions.id, sha256(currentToken))));
    },

    /** Sign out everywhere else. */
    async revokeOtherSessions(userId: string, currentToken: string) {
      await db.delete(tables.sessions).where(and(eq(tables.sessions.userId, userId), ne(tables.sessions.id, sha256(currentToken))));
    },

    async renameWorkspace(actor: Actor, raw: unknown) {
      if (actor.type !== 'user' || actor.role === 'member') throw forbidden('Only owners and admins can rename the workspace');
      const input = z.object({ name: z.string().trim().min(1).max(100) }).parse(raw);
      await db.update(tables.workspaces).set({ name: input.name }).where(eq(tables.workspaces.id, actor.workspaceId));
      return { name: input.name };
    },

    /** Resolve a session cookie. `workspaceId` picks the active workspace; defaults to the first one. */
    async resolveSession(token: string, workspaceId?: string | null): Promise<SessionInfo | null> {
      if (!token.startsWith('orbs_')) return null;
      const [row] = await db
        .select({ user: tables.users })
        .from(tables.sessions)
        .innerJoin(tables.users, eq(tables.users.id, tables.sessions.userId))
        .where(and(eq(tables.sessions.id, sha256(token)), gt(tables.sessions.expiresAt, new Date())));
      if (!row) return null;

      const workspaces = await db
        .select({ id: tables.workspaces.id, name: tables.workspaces.name, role: tables.memberships.role })
        .from(tables.memberships)
        .innerJoin(tables.workspaces, eq(tables.workspaces.id, tables.memberships.workspaceId))
        .where(eq(tables.memberships.userId, row.user.id))
        .orderBy(tables.memberships.createdAt);

      const active = workspaceId ? workspaces.find((w) => w.id === workspaceId) : workspaces[0];
      if (workspaceId && !active) throw forbidden('You are not a member of this workspace');
      if (!active) throw badRequest('User has no workspace');

      return {
        user: { id: row.user.id, email: row.user.email, name: row.user.name },
        workspaces,
        actor: { type: 'user', userId: row.user.id, workspaceId: active.id, role: active.role },
      };
    },
  };
}
