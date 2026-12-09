import { tables } from '@orbitry/db';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { requireUser, type Actor } from '../actor';
import type { CoreContext } from '../context';
import { forbidden } from '../errors';
import { guardrailsSchema, type Guardrails } from '../guardrails';
import { auditService } from './audit';

const settingsPatch = z.object({
  guardrails: guardrailsSchema.partial().optional(),
  /** Slack-compatible incoming webhook. null removes it. */
  notifyWebhookUrl: z
    .url()
    .startsWith('https://')
    .refine((u) => !isPrivateHost(new URL(u).hostname), 'Webhook must point to a public host')
    .nullish(),
});

/** Blocks literal internal addresses. DNS names resolving to private IPs are not caught (documented). */
export function isPrivateHost(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.internal') || h.endsWith('.local')) return true;
  if (h.includes(':')) return h === '::' || h === '::1' || /^f[cd]/.test(h) || h.startsWith('fe80') || h.startsWith('::ffff:');
  const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

export function settingsService(ctx: CoreContext) {
  const { db } = ctx;
  const audit = auditService(ctx);

  async function row(workspaceId: string) {
    const [r] = await db.select().from(tables.workspaceSettings).where(eq(tables.workspaceSettings.workspaceId, workspaceId));
    return r;
  }

  return {
    async guardrails(workspaceId: string): Promise<Guardrails> {
      return guardrailsSchema.parse((await row(workspaceId))?.guardrails ?? {});
    },

    async notifyUrl(workspaceId: string): Promise<string | null> {
      const r = await row(workspaceId);
      return r?.notifyWebhookEnc ? ctx.box.decrypt(r.notifyWebhookEnc) : null;
    },

    async get(actor: Actor) {
      requireUser(actor);
      const r = await row(actor.workspaceId);
      return {
        guardrails: guardrailsSchema.parse(r?.guardrails ?? {}),
        notifyWebhookConfigured: Boolean(r?.notifyWebhookEnc),
      };
    },

    async update(actor: Actor, raw: unknown) {
      const user = requireUser(actor);
      if (user.role === 'member') throw forbidden('Only owners and admins can change settings');
      const input = settingsPatch.parse(raw);
      const current = await row(actor.workspaceId);
      const guardrails = guardrailsSchema.parse({ ...(current?.guardrails ?? {}), ...(input.guardrails ?? {}) });
      const notifyWebhookEnc =
        input.notifyWebhookUrl === undefined
          ? (current?.notifyWebhookEnc ?? null)
          : input.notifyWebhookUrl === null
            ? null
            : ctx.box.encrypt(input.notifyWebhookUrl);
      await db
        .insert(tables.workspaceSettings)
        .values({ workspaceId: actor.workspaceId, guardrails, notifyWebhookEnc })
        .onConflictDoUpdate({
          target: tables.workspaceSettings.workspaceId,
          set: { guardrails, notifyWebhookEnc, updatedAt: new Date() },
        });
      await audit.record(actor, 'settings.updated', undefined, {
        guardrails: input.guardrails,
        notifyWebhook: input.notifyWebhookUrl === undefined ? undefined : input.notifyWebhookUrl ? 'set' : 'removed',
      });
      return { guardrails, notifyWebhookConfigured: Boolean(notifyWebhookEnc) };
    },
  };
}
