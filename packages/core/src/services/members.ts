import { tables } from '@orbitry/db';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { requireUser, type Actor } from '../actor';
import type { CoreContext } from '../context';
import { hashPassword, sha256, verifyPassword } from '../crypto';
import { badRequest, conflict, forbidden, notFound, unauthorized } from '../errors';
import { newId, randomString } from '../ids';
import { auditService } from './audit';
import { assertWithinPlan } from '../plans';

const INVITE_DAYS = 7;

export const inviteInput = z.object({
  email: z.email().transform((s) => s.toLowerCase()),
  role: z.enum(['admin', 'member']).default('member'),
});

export const acceptInput = z.object({
  token: z.string().min(10),
  password: z.string().min(8),
  name: z.string().trim().min(1).max(100).optional(),
});

function requireAdmin(actor: Actor) {
  const user = requireUser(actor);
  if (user.role === 'member') throw forbidden('Only owners and admins can manage members');
  return user;
}

export function membersService(ctx: CoreContext) {
  const { db } = ctx;
  const audit = auditService(ctx);

  return {
    async list(actor: Actor) {
      requireUser(actor);
      const members = await db
        .select({ userId: tables.users.id, email: tables.users.email, name: tables.users.name, role: tables.memberships.role })
        .from(tables.memberships)
        .innerJoin(tables.users, eq(tables.users.id, tables.memberships.userId))
        .where(eq(tables.memberships.workspaceId, actor.workspaceId))
        .orderBy(tables.memberships.createdAt);
      const invites = await db
        .select({ id: tables.invites.id, email: tables.invites.email, role: tables.invites.role, expiresAt: tables.invites.expiresAt })
        .from(tables.invites)
        .where(
          and(
            eq(tables.invites.workspaceId, actor.workspaceId),
            isNull(tables.invites.acceptedAt),
            gt(tables.invites.expiresAt, new Date()),
          ),
        );
      return { members, invites };
    },

    /** Returns the raw invite token once; share the link out of band. */
    async invite(actor: Actor, raw: unknown) {
      const user = requireAdmin(actor);
      const input = inviteInput.parse(raw);
      const existing = await db
        .select({ id: tables.users.id })
        .from(tables.memberships)
        .innerJoin(tables.users, eq(tables.users.id, tables.memberships.userId))
        .where(and(eq(tables.memberships.workspaceId, actor.workspaceId), eq(tables.users.email, input.email)));
      if (existing.length) throw conflict('This person is already a member');
      await assertWithinPlan(ctx, actor.workspaceId, 'members');
      const token = `orbi_${randomString(40)}`;
      const id = newId('inv');
      await db.insert(tables.invites).values({
        id,
        workspaceId: actor.workspaceId,
        email: input.email,
        role: input.role,
        tokenHash: sha256(token),
        createdBy: user.userId,
        expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000),
      });
      await audit.record(actor, 'member.invited', { type: 'invite', id }, { email: input.email, role: input.role });
      const acceptUrl = `/invite/${token}`;
      // Email the invite when a provider is set; the link is also returned to copy by hand.
      let emailed = false;
      if (ctx.mailer.delivers) {
        const [[inviter], [space]] = await Promise.all([
          db.select({ name: tables.users.name, email: tables.users.email }).from(tables.users).where(eq(tables.users.id, user.userId)),
          db.select({ name: tables.workspaces.name }).from(tables.workspaces).where(eq(tables.workspaces.id, actor.workspaceId)),
        ]);
        try {
          await ctx.mailer.send({
            to: input.email,
            subject: `${inviter?.name ?? inviter?.email ?? 'A teammate'} invited you to ${space?.name ?? 'their workspace'} on Orbitry`,
            text: `${inviter?.name ?? inviter?.email ?? 'A teammate'} invited you to join ${space?.name ?? 'their workspace'} on Orbitry, where the team tracks its apps' growth.\n\nThe invite works for ${INVITE_DAYS} days.`,
            action: { label: 'Accept the invite', url: `${ctx.appUrl}${acceptUrl}` },
          });
          emailed = true;
        } catch (e) {
          ctx.logger.warn('invite email failed', { error: (e as Error).message });
        }
      }
      return { id, email: input.email, role: input.role, token, acceptUrl, emailed };
    },

    async revokeInvite(actor: Actor, inviteId: string) {
      requireAdmin(actor);
      const res = await db
        .delete(tables.invites)
        .where(and(eq(tables.invites.id, inviteId), eq(tables.invites.workspaceId, actor.workspaceId)))
        .returning({ id: tables.invites.id });
      if (!res.length) throw notFound('Invite');
      await audit.record(actor, 'member.invite_revoked', { type: 'invite', id: inviteId });
    },

    /**
     * Accept an invite. New emails get an account; existing accounts must prove the password.
     * Returns the user id so the caller can start a session.
     */
    async accept(raw: unknown): Promise<{ userId: string; workspaceId: string }> {
      const input = acceptInput.parse(raw);
      const [invite] = await db.select().from(tables.invites).where(eq(tables.invites.tokenHash, sha256(input.token)));
      if (!invite || invite.acceptedAt || invite.expiresAt < new Date()) throw badRequest('This invite is invalid or expired');

      const [user] = await db.select().from(tables.users).where(eq(tables.users.email, invite.email));
      let userId: string;
      if (user) {
        if (!(await verifyPassword(input.password, user.passwordHash))) throw unauthorized('Wrong password for this account');
        userId = user.id;
      } else {
        userId = newId('usr');
        await db.insert(tables.users).values({
          id: userId,
          email: invite.email,
          name: input.name ?? null,
          passwordHash: await hashPassword(input.password),
        });
      }
      await db.transaction(async (tx) => {
        await tx
          .insert(tables.memberships)
          .values({ workspaceId: invite.workspaceId, userId, role: invite.role })
          .onConflictDoNothing();
        await tx.update(tables.invites).set({ acceptedAt: new Date() }).where(eq(tables.invites.id, invite.id));
      });
      await audit.record({ type: 'user', userId, workspaceId: invite.workspaceId, role: invite.role }, 'member.joined', {
        type: 'user',
        id: userId,
      });
      return { userId, workspaceId: invite.workspaceId };
    },

    async setRole(actor: Actor, userId: string, raw: unknown) {
      const me = requireAdmin(actor);
      const { role } = z.object({ role: z.enum(['admin', 'member']) }).parse(raw);
      const [target] = await db
        .select()
        .from(tables.memberships)
        .where(and(eq(tables.memberships.workspaceId, actor.workspaceId), eq(tables.memberships.userId, userId)));
      if (!target) throw notFound('Member');
      if (target.role === 'owner') throw forbidden('The owner role cannot be changed');
      if (target.userId === me.userId) throw forbidden('You cannot change your own role');
      await db
        .update(tables.memberships)
        .set({ role })
        .where(and(eq(tables.memberships.workspaceId, actor.workspaceId), eq(tables.memberships.userId, userId)));
      await audit.record(actor, 'member.role_changed', { type: 'user', id: userId }, { role });
    },

    async remove(actor: Actor, userId: string) {
      requireAdmin(actor);
      const [target] = await db
        .select()
        .from(tables.memberships)
        .where(and(eq(tables.memberships.workspaceId, actor.workspaceId), eq(tables.memberships.userId, userId)));
      if (!target) throw notFound('Member');
      if (target.role === 'owner') throw forbidden('The owner cannot be removed');
      await db
        .delete(tables.memberships)
        .where(and(eq(tables.memberships.workspaceId, actor.workspaceId), eq(tables.memberships.userId, userId)));
      await audit.record(actor, 'member.removed', { type: 'user', id: userId });
    },
  };
}
