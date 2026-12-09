import type { CoreContext } from '../context';
import { settingsService } from './settings';

/**
 * Fire-and-forget notifications to the workspace's Slack-compatible webhook
 * (`{ text }` payload). Failures are logged, never thrown: a broken webhook must not block work.
 */
export function notifyService(ctx: CoreContext) {
  const settings = settingsService(ctx);
  return {
    async send(workspaceId: string, text: string): Promise<boolean> {
      const url = await settings.notifyUrl(workspaceId);
      if (!url) return false;
      try {
        const res = await ctx.fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ text }),
          signal: AbortSignal.timeout(5000),
        });
        if (!res.ok) ctx.logger.warn('notification failed', { workspaceId, status: res.status });
        return res.ok;
      } catch (err) {
        ctx.logger.warn('notification failed', { workspaceId, error: (err as Error).message });
        return false;
      }
    },
  };
}
