import { tables } from '@orbitry/db';
import { and, count, eq, gt, ne } from 'drizzle-orm';
import { z } from 'zod';
import type { Actor, Role } from '../actor';
import type { CoreContext } from '../context';
import { hashPassword, sha256, verifyPassword } from '../crypto';
import { badRequest, conflict, forbidden, unauthorized } from '../errors';
import { newId, randomString } from '../ids';

const SESSION_DAYS = 30;
const RESET_MINUTES = 60;
const VERIFY_HOURS = 48;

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
  user: { id: string; email: string; name: string | null; emailVerified: boolean };
  workspaces: { id: string; name: string; role: Role }[];
  actor: Actor & { type: 'user' };
}

export const DEMO_EMAIL = 'demo@example.com';

export function authService(ctx: CoreContext) {
  const { db } = ctx;

  const googleRedirectUri = () => `${ctx.publicUrl.replace(/\/$/, '')}/auth/google/callback`;

  async function createSession(userId: string) {
    const token = `orbs_${randomString(40)}`;
    const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
    await db.insert(tables.sessions).values({ id: sha256(token), userId, expiresAt });
    return { token, expiresAt };
  }

  /** Email a one-time link that confirms the address. Doubles as the welcome email. */
  async function sendVerification(user: { id: string; email: string; name: string | null }, welcome: boolean) {
    const token = `orbv_${randomString(40)}`;
    await db.insert(tables.emailVerifications).values({ id: sha256(token), userId: user.id, email: user.email, expiresAt: new Date(Date.now() + VERIFY_HOURS * 3_600_000) });
    await ctx.mailer.send({
      to: user.email,
      subject: welcome ? 'Welcome to Orbitry: confirm your email' : 'Confirm your email for Orbitry',
      text: `${welcome ? `Welcome${user.name ? `, ${user.name.split(' ')[0]}` : ''}. ` : ''}Confirm that this is your email so you can get password resets, invites and alerts here.\n\nThe link works once, for ${VERIFY_HOURS} hours. If you did not sign up for Orbitry, ignore this email.`,
      action: { label: 'Confirm my email', url: `${ctx.appUrl}/verify-email?token=${token}` },
    });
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
      await sendVerification({ id: userId, email: input.email, name: input.name ?? null }, true).catch(() => {});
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

    /** Where "Continue with Google" sends the browser. `state` is checked again on the way back. */
    googleAuthUrl(state: string) {
      if (!ctx.google) throw badRequest('Google sign-in is not set up on this server');
      const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      url.searchParams.set('client_id', ctx.google.clientId);
      url.searchParams.set('redirect_uri', googleRedirectUri());
      url.searchParams.set('response_type', 'code');
      url.searchParams.set('scope', 'openid email profile');
      url.searchParams.set('state', state);
      url.searchParams.set('prompt', 'select_account');
      return url.toString();
    },

    /**
     * Finish Google sign-in: trade the code for the profile, then sign in the matching account,
     * link it by verified email, or create one (when sign-ups are open).
     */
    async googleCallback(code: string) {
      if (!ctx.google) throw badRequest('Google sign-in is not set up on this server');
      const tokenRes = await ctx.fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: ctx.google.clientId,
          client_secret: ctx.google.clientSecret,
          redirect_uri: googleRedirectUri(),
          grant_type: 'authorization_code',
        }),
      });
      const tokens = (await tokenRes.json().catch(() => null)) as { access_token?: string; error?: string } | null;
      if (!tokenRes.ok || !tokens?.access_token) throw unauthorized(`Google sign-in failed${tokens?.error ? ` (${tokens.error})` : ''}`);
      const infoRes = await ctx.fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { authorization: `Bearer ${tokens.access_token}` } });
      const info = (await infoRes.json().catch(() => null)) as { sub?: string; email?: string; email_verified?: boolean; name?: string } | null;
      if (!infoRes.ok || !info?.sub || !info.email) throw unauthorized('Google did not share the account email');
      if (!info.email_verified) throw unauthorized('Verify this email with Google first');
      const email = info.email.toLowerCase();

      let [user] = await db.select().from(tables.users).where(eq(tables.users.googleSub, info.sub));
      if (!user) {
        [user] = await db.select().from(tables.users).where(eq(tables.users.email, email));
        if (user) {
          // The email owner just proved it through Google. If the account was made with a password
          // by someone who never confirmed the email, that password and its sessions are not theirs.
          const unproven = !user.emailVerifiedAt;
          await db
            .update(tables.users)
            .set({
              googleSub: info.sub,
              name: user.name ?? info.name ?? null,
              emailVerifiedAt: new Date(),
              ...(unproven ? { passwordHash: await hashPassword(randomString(32)) } : {}),
            })
            .where(eq(tables.users.id, user.id));
          if (unproven) await db.delete(tables.sessions).where(eq(tables.sessions.userId, user.id));
        }
      } else if (!user.emailVerifiedAt) {
        await db.update(tables.users).set({ emailVerifiedAt: new Date() }).where(eq(tables.users.id, user.id));
      }
      let created = false;
      if (!user) {
        const [{ n } = { n: 0 }] = await db.select({ n: count() }).from(tables.users);
        if (n > 0 && !ctx.allowSignup) throw forbidden('Sign-ups are closed on this instance: ask for an invite');
        const userId = newId('usr');
        const workspaceId = newId('ws');
        const first = info.name?.split(' ')[0];
        await db.transaction(async (tx) => {
          // No password: this account signs in with Google until a reset sets one.
          await tx.insert(tables.users).values({ id: userId, email, name: info.name ?? null, googleSub: info.sub, emailVerifiedAt: new Date(), passwordHash: await hashPassword(randomString(32)) });
          await tx.insert(tables.workspaces).values({ id: workspaceId, name: first ? `${first}'s studio` : 'My workspace' });
          await tx.insert(tables.memberships).values({ workspaceId, userId, role: 'owner' });
        });
        [user] = await db.select().from(tables.users).where(eq(tables.users.id, userId));
        created = true;
      }
      return { userId: user!.id, created, ...(await createSession(user!.id)) };
    },

    /** Email a reset link. Answers the same whether or not the account exists. */
    async requestPasswordReset(raw: unknown) {
      const { email } = z.object({ email: z.email().transform((s) => s.toLowerCase()) }).parse(raw);
      const [user] = await db.select().from(tables.users).where(eq(tables.users.email, email));
      if (!user || user.email === DEMO_EMAIL) return { sent: true };
      const token = `orbr_${randomString(40)}`;
      await db.insert(tables.passwordResets).values({ id: sha256(token), userId: user.id, expiresAt: new Date(Date.now() + RESET_MINUTES * 60_000) });
      await ctx.mailer.send({
        to: user.email,
        subject: 'Reset your Orbitry password',
        text: `Someone (hopefully you) asked to reset the password of your Orbitry account.\n\nThe link works once, for ${RESET_MINUTES} minutes. If you did not ask, ignore this email: your password stays the same.`,
        action: { label: 'Choose a new password', url: `${ctx.appUrl}/reset-password?token=${token}` },
      });
      return { sent: true };
    },

    /** Set a new password from a reset link; signs out every other session. */
    async resetPassword(raw: unknown) {
      const input = z.object({ token: z.string().min(10), password: z.string().min(8, 'Password must be at least 8 characters') }).parse(raw);
      const [row] = await db.select().from(tables.passwordResets).where(eq(tables.passwordResets.id, sha256(input.token)));
      if (!row || row.usedAt || row.expiresAt < new Date()) throw badRequest('This reset link has expired or was already used: ask for a new one');
      await db.update(tables.passwordResets).set({ usedAt: new Date() }).where(eq(tables.passwordResets.id, row.id));
      // The link went to the inbox, so the email is proven too.
      await db.update(tables.users).set({ passwordHash: await hashPassword(input.password), emailVerifiedAt: new Date() }).where(eq(tables.users.id, row.userId));
      await db.delete(tables.sessions).where(eq(tables.sessions.userId, row.userId));
      return { userId: row.userId, ...(await createSession(row.userId)) };
    },

    /** Confirm the email from the link we sent. */
    async verifyEmail(raw: unknown) {
      const { token } = z.object({ token: z.string().min(10) }).parse(raw);
      const [row] = await db.select().from(tables.emailVerifications).where(eq(tables.emailVerifications.id, sha256(token)));
      if (!row || row.usedAt || row.expiresAt < new Date()) throw badRequest('This link has expired or was already used: send a new one from the banner in Orbitry');
      const [user] = await db.select().from(tables.users).where(eq(tables.users.id, row.userId));
      if (!user || user.email !== row.email) throw badRequest('This link is for an email this account no longer uses');
      await db.update(tables.emailVerifications).set({ usedAt: new Date() }).where(eq(tables.emailVerifications.id, row.id));
      await db.update(tables.users).set({ emailVerifiedAt: new Date() }).where(eq(tables.users.id, user.id));
      return { verified: true, email: user.email };
    },

    /** Send the confirmation link again. */
    async resendVerification(userId: string) {
      const [user] = await db.select().from(tables.users).where(eq(tables.users.id, userId));
      if (!user) throw unauthorized('Sign in again');
      if (user.emailVerifiedAt || user.email === DEMO_EMAIL) return { sent: false, verified: true };
      await sendVerification(user, false);
      return { sent: true, verified: false };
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
        user: { id: row.user.id, email: row.user.email, name: row.user.name, emailVerified: Boolean(row.user.emailVerifiedAt) || row.user.email === DEMO_EMAIL },
        workspaces,
        actor: { type: 'user', userId: row.user.id, workspaceId: active.id, role: active.role },
      };
    },
  };
}
