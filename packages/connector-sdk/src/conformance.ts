import type { AnyConnector, DateRange, SyncResult } from './index';
import { CAPABILITIES, CATEGORIES } from './index';
import { isMetricName } from './metrics';

/**
 * Static checks every connector must pass before Orbitry loads it.
 * Returns readable problems; an empty array means the definition is usable.
 */
export function checkConnector(value: unknown): string[] {
  const c = value as Partial<AnyConnector> | null;
  const problems: string[] = [];
  if (!c || typeof c !== 'object') return ['not an object'];
  const isSchema = (s: unknown) => !!s && typeof (s as { safeParse?: unknown }).safeParse === 'function';
  const fn = (v: unknown) => typeof v === 'function';

  if (typeof c.id !== 'string' || !/^[a-z0-9][a-z0-9-]{1,40}$/.test(c.id)) problems.push('id: 2-41 lowercase letters, digits or dashes');
  if (typeof c.name !== 'string' || !c.name.trim()) problems.push('name is required');
  if (typeof c.description !== 'string' || !c.description.trim()) problems.push('description is required');
  if (c.category !== undefined && !CATEGORIES.includes(c.category)) problems.push(`category must be one of ${CATEGORIES.join(', ')}`);
  if (c.scope !== 'app' && c.scope !== 'workspace') problems.push("scope must be 'app' or 'workspace'");
  if (!isSchema(c.credentialsSchema)) problems.push('credentialsSchema must be a zod schema');
  if (!isSchema(c.configSchema)) problems.push('configSchema must be a zod schema');
  if (!Array.isArray(c.capabilities) || !c.capabilities.length) problems.push('capabilities must list at least one capability');
  const caps = new Set(Array.isArray(c.capabilities) ? c.capabilities : []);
  for (const cap of caps) if (!CAPABILITIES.includes(cap)) problems.push(`unknown capability ${String(cap)}`);
  if (c.docsUrl !== undefined && !/^https:\/\//.test(String(c.docsUrl))) problems.push('docsUrl must be https');

  // Capabilities promise behaviour: the matching functions must exist.
  const needs: [string, boolean][] = [
    ['read:metrics', fn(c.sync)],
    ['read:campaigns', fn(c.sync)],
    ['read:reviews', fn(c.sync)],
    ['webhooks', fn(c.handleWebhook)],
    ['write:campaigns', !!c.campaignActions && Object.values(c.campaignActions).some(fn)],
    ['publish:content', !!c.publisher && fn(c.publisher.publish) && Array.isArray(c.publisher.media) && c.publisher.media.length > 0],
    ['read:insights', fn(c.publisher?.insights)],
    ['read:comments', !!c.publisher?.comments && fn(c.publisher.comments.list) && fn(c.publisher.comments.reply)],
    ['read:ad_library', fn(c.adLibrary?.search)],
  ];
  for (const [cap, ok] of needs) if (caps.has(cap as never) && !ok) problems.push(`capability ${cap} is declared but its implementation is missing`);
  // And the other way round: the catalogue and agents rely on capabilities to know what a connector can do.
  const implemented: [string, boolean][] = [
    ['webhooks', fn(c.handleWebhook)],
    ['write:campaigns', !!c.campaignActions && Object.values(c.campaignActions).some(fn)],
    ['publish:content', !!c.publisher],
    ['read:reviews', !!c.reviewActions],
    ['read:insights', fn(c.publisher?.insights)],
    ['read:comments', !!c.publisher?.comments],
    ['read:ad_library', !!c.adLibrary],
  ];
  for (const [cap, has] of implemented) if (has && !caps.has(cap as never)) problems.push(`implements ${cap} but does not declare it in capabilities`);
  if (c.publisher?.comments && !(Number(c.publisher.comments.maxReplyLength) > 0)) problems.push('publisher.comments needs a positive maxReplyLength');
  if (c.reviewActions && (!fn(c.reviewActions.reply) || !(Number(c.reviewActions.maxReplyLength) > 0))) problems.push('reviewActions needs reply() and a positive maxReplyLength');
  if (c.campaignActions?.createOptionsSchema && !isSchema(c.campaignActions.createOptionsSchema)) problems.push('campaignActions.createOptionsSchema must be a zod schema');
  if (c.publisher?.optionsSchema && !isSchema(c.publisher.optionsSchema)) problems.push('publisher.optionsSchema must be a zod schema');
  for (const k of ['lookbackDays', 'backfillDays', 'minSyncIntervalMinutes'] as const) {
    const v = c[k];
    if (v !== undefined && !(Number.isInteger(v) && v > 0)) problems.push(`${k} must be a positive integer`);
  }
  return problems;
}

/** Checks a sync result the way Orbitry will store it. */
export function checkSyncResult(result: SyncResult, range?: DateRange): string[] {
  const problems: string[] = [];
  if (!result || !Array.isArray(result.metrics)) return ['sync must return { metrics: [] }'];
  result.metrics.forEach((m, i) => {
    const at = `metrics[${i}]`;
    if (!isMetricName(m.metric)) problems.push(`${at}: unknown metric "${m.metric}" (see METRICS; propose new ones upstream)`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(m.date)) problems.push(`${at}: date must be YYYY-MM-DD`);
    else if (range && (m.date < range.from || m.date > range.to)) problems.push(`${at}: date ${m.date} outside the requested range`);
    if (!Number.isFinite(m.value)) problems.push(`${at}: value must be a finite number`);
    if (m.mode !== 'set' && m.mode !== 'increment') problems.push(`${at}: mode must be set or increment`);
    if (m.country !== undefined && !/^[A-Z]{2}$/.test(m.country)) problems.push(`${at}: country must be ISO alpha-2 upper case`);
  });
  for (const [i, c] of (result.campaigns ?? []).entries()) {
    if (!c.externalId || !c.name) problems.push(`campaigns[${i}]: externalId and name are required`);
  }
  for (const [i, r] of (result.reviews ?? []).entries()) {
    if (!r.externalId || !(r.rating >= 1 && r.rating <= 5)) problems.push(`reviews[${i}]: externalId and a 1-5 rating are required`);
  }
  return problems.slice(0, 50);
}
