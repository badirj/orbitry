import type { Core } from '@orbitry/core';

export interface SchedulerOptions {
  intervalMinutes: number;
  /** How often to look for due connections. */
  tickSeconds?: number;
}

/**
 * Minimal in-process scheduler: every tick, sync connections whose last sync is older than
 * `intervalMinutes`. Runs are serialized so a slow platform never stacks up overlapping syncs.
 * A queue (BullMQ / pg-boss) replaces this once there are publish jobs and retries to manage.
 */
export function startScheduler(core: Core, opts: SchedulerOptions) {
  let running = false;
  let stopped = false;
  const tick = async () => {
    if (running || stopped) return;
    running = true;
    try {
      const content = await core.content.runDue();
      if (content.published) core.ctx.logger.info('published scheduled posts', content);
      await core.idempotency.purge();
      const engagement = await core.engagement.refresh();
      if (engagement.insights || engagement.newComments) core.ctx.logger.info('engagement refreshed', engagement);
      const scans = await core.competitors.scanDue();
      if (scans.some((s) => s.added || s.errors.length)) core.ctx.logger.info('competitor ads scanned', { scans });
      const insights = await core.insights.runDue();
      if (insights.added || insights.reports) core.ctx.logger.info('insights', insights);
      const aso = await core.aso.runDue();
      if (aso.keywords || aso.events) core.ctx.logger.info('aso checked', aso);
      const expired = await core.actions.expirePending();
      if (expired) core.ctx.logger.info('expired pending action requests', { expired });
      const results = await core.sync.runDue(opts.intervalMinutes);
      if (results.length) core.ctx.logger.info('scheduled sync finished', { results });
      // Rules run after syncs so they see fresh numbers.
      const rules = await core.rules.runDue(60);
      const triggered = rules.flatMap((x) => x.results.filter((r) => r.outcome !== 'cooldown'));
      if (triggered.length) core.ctx.logger.info('rules triggered', { triggered });
    } catch (err) {
      core.ctx.logger.error('scheduler tick failed', { error: (err as Error).message });
    } finally {
      running = false;
    }
  };
  const timer = setInterval(tick, (opts.tickSeconds ?? 60) * 1000);
  timer.unref?.();
  void tick();
  return {
    tick,
    stop() {
      stopped = true;
      clearInterval(timer);
    },
  };
}
