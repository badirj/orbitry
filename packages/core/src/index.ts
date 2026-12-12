import type { Logger } from '@orbitry/connector-sdk';
import type { Database } from '@orbitry/db';
import { defaultRegistry, type ConnectorRegistry } from '@orbitry/registry';
import { consoleLogger, type CoreContext } from './context';
import { SecretBox } from './crypto';
import { diskStorage, type Storage } from './storage';
import type { VideoRenderer } from './video';
import { videosService } from './services/videos';
import { attributionService } from './services/attribution';
import { guardedFetch } from './net';
import { calendarService } from './services/calendar';
import { homeService } from './services/home';
import { idempotencyService } from './services/idempotency';
import { engagementService } from './services/engagement';
import { assistantService } from './services/assistant';
import { competitorsService } from './services/competitors';
import { asoService } from './services/aso';
import { insightsService } from './services/insights';
import { goalsService } from './services/goals';
import { setupService } from './services/setup';
import { billingService, type StripeBillingConfig } from './services/billing';
import { movesService } from './services/moves';
import { logMailer, type Mailer } from './email';
import type { AiProvider } from './ai';
import { actionsService } from './services/actions';
import { apiKeysService } from './services/apiKeys';
import { appsService } from './services/apps';
import { auditService } from './services/audit';
import { authService } from './services/auth';
import { campaignsService } from './services/campaigns';
import { connectionsService } from './services/connections';
import { contentService } from './services/content';
import { membersService } from './services/members';
import { metricsService } from './services/metrics';
import { notifyService } from './services/notify';
import { reviewsService } from './services/reviews';
import { rulesService } from './services/rules';
import { settingsService } from './services/settings';
import { syncService } from './services/sync';
import { webhooksService } from './services/webhooks';

export * from './actor';
export * from './errors';
export { SecretBox, hashPassword, verifyPassword, sha256 } from './crypto';
export { newId } from './ids';
export { diskStorage, memoryStorage, type Storage } from './storage';
export type { VideoRenderer, VideoTemplateInfo } from './video';
export { aiFromEnv, anthropicProvider, DEFAULT_AI_MODEL, type AiProvider, type AiRequest } from './ai';
export { sumMetrics } from './services/engagement';
export { advertiserMatches, mapItunes, WINNER_DAYS } from './services/competitors';
export { difficultyOf, diffListing } from './services/aso';
export { parsePlayPage, playPackageOf } from './services/competitors';
export { anomaly, weekStart } from './services/insights';
export { GOAL_METRICS, monthOf, project } from './services/goals';
export { PLANS, planById, type Plan, type PlanId } from './plans';
export { verifyStripeSignature, type StripeBillingConfig } from './services/billing';
export { logMailer, memoryMailer, resendMailer, renderEmail, type Mailer, type EmailMessage } from './email';
export { rankMoves } from './services/moves';
export * from './guardrails';
export { consoleLogger, silentLogger, type CoreContext } from './context';
export { GROUP_BY, addDays, today, writeMetricPoints, type MetricsQuery, type MetricsRow } from './services/metrics';
export type { SessionInfo } from './services/auth';
export type { App } from './services/apps';

export interface CoreOptions {
  db: Database;
  secretKey: string;
  registry?: ConnectorRegistry;
  logger?: Logger;
  fetch?: typeof fetch;
  publicUrl?: string;
  allowSignup?: boolean;
  demoLogin?: boolean;
  storage?: Storage;
  maxUploadBytes?: number;
  videoRenderer?: VideoRenderer | null;
  /** Let connectors reach private/LAN hosts (self-hosted analytics on the same network). Default false. */
  allowPrivateHosts?: boolean;
  /** Model for the assistant (captions, reply drafts). Null or missing: AI features off. */
  ai?: AiProvider | null;
  /** Dashboard address for links and redirects. Default: publicUrl. */
  appUrl?: string;
  /** The hosted service: open sign-up, plans and limits. */
  cloud?: boolean;
  mailer?: Mailer;
  billing?: StripeBillingConfig | null;
  google?: { clientId: string; clientSecret: string } | null;
}

export function createCore(opts: CoreOptions) {
  const ctx: CoreContext = {
    db: opts.db,
    box: new SecretBox(opts.secretKey),
    registry: opts.registry ?? defaultRegistry,
    logger: opts.logger ?? consoleLogger,
    fetch: opts.fetch ?? globalThis.fetch,
    connectorFetch: guardedFetch(opts.fetch ?? globalThis.fetch, opts.allowPrivateHosts ?? false),
    publicUrl: opts.publicUrl ?? 'http://localhost:4000',
    allowSignup: opts.allowSignup ?? false,
    demoLogin: opts.demoLogin ?? false,
    storage: opts.storage ?? diskStorage('.data/assets'),
    maxUploadBytes: opts.maxUploadBytes ?? 256 * 1024 * 1024,
    videoRenderer: opts.videoRenderer ?? null,
    ai: opts.ai ?? null,
    appUrl: (opts.appUrl ?? opts.publicUrl ?? 'http://localhost:4000').replace(/\/$/, ''),
    cloud: opts.cloud ?? false,
    mailer: opts.mailer ?? logMailer(opts.logger ?? consoleLogger),
    billing: opts.billing ?? null,
    google: opts.google ?? null,
  };
  return {
    ctx,
    auth: authService(ctx),
    apps: appsService(ctx),
    members: membersService(ctx),
    apiKeys: apiKeysService(ctx),
    connections: connectionsService(ctx),
    metrics: metricsService(ctx),
    campaigns: campaignsService(ctx),
    sync: syncService(ctx),
    webhooks: webhooksService(ctx),
    audit: auditService(ctx),
    settings: settingsService(ctx),
    notify: notifyService(ctx),
    actions: actionsService(ctx),
    rules: rulesService(ctx),
    reviews: reviewsService(ctx),
    content: contentService(ctx),
    videos: videosService(ctx),
    attribution: attributionService(ctx),
    calendar: calendarService(ctx),
    home: homeService(ctx),
    idempotency: idempotencyService(ctx),
    engagement: engagementService(ctx),
    assistant: assistantService(ctx),
    competitors: competitorsService(ctx),
    aso: asoService(ctx),
    insights: insightsService(ctx),
    goals: goalsService(ctx),
    setup: setupService(ctx),
    billing: billingService(ctx),
    moves: movesService(ctx),
  };
}

export type Core = ReturnType<typeof createCore>;
export { loadRegistry, connectorSource } from '@orbitry/registry';
