import type { z } from 'zod';
import type { MetricPoint } from './metrics';

export * from './metrics';

export type Capability =
  | 'read:metrics'
  | 'read:campaigns'
  | 'write:campaigns'
  | 'publish:content'
  | 'read:reviews'
  | 'webhooks';

export interface Logger {
  info(msg: string, data?: Record<string, unknown>): void;
  warn(msg: string, data?: Record<string, unknown>): void;
  error(msg: string, data?: Record<string, unknown>): void;
}

export interface DateRange {
  /** inclusive, YYYY-MM-DD */
  from: string;
  /** inclusive, YYYY-MM-DD */
  to: string;
}

export interface SyncContext<C, K> {
  credentials: C;
  config: K;
  range: DateRange;
  fetch: typeof fetch;
  logger: Logger;
  signal?: AbortSignal;
}

/** Campaign metadata so metrics keyed by campaignId can be shown with names and budgets. */
export interface CampaignRecord {
  externalId: string;
  name: string;
  /** Normalized: active, paused, archived, deleted, other */
  status: 'active' | 'paused' | 'archived' | 'deleted' | 'other';
  /** The platform's own status string, e.g. Meta effective_status */
  rawStatus?: string;
  objective?: string;
  /** USD per day, when the campaign has a daily budget */
  dailyBudget?: number | null;
  /** USD, when the campaign has a lifetime budget */
  lifetimeBudget?: number | null;
  updatedAt?: Date | null;
}

export interface SyncResult {
  metrics: MetricPoint[];
  campaigns?: CampaignRecord[];
}

export interface WebhookRequest {
  headers: Record<string, string>;
  rawBody: string;
}

export interface WebhookEvent {
  /** Stable id from the source; used to drop duplicate deliveries. */
  externalId: string;
  type: string;
  occurredAt: Date;
  payload: unknown;
  metrics: MetricPoint[];
}

export interface WebhookContext<C, K> {
  credentials: C;
  config: K;
  request: WebhookRequest;
  logger: Logger;
}

export interface ConnectorDefinition<CS extends z.ZodType = z.ZodType, KS extends z.ZodType = z.ZodType> {
  id: string;
  name: string;
  description: string;
  /** Link to setup docs shown in the dashboard. */
  docsUrl?: string;
  capabilities: Capability[];
  /** Secrets. Stored encrypted, never returned by the API. */
  credentialsSchema: CS;
  /** Non-secret settings. */
  configSchema: KS;
  /** Days re-pulled on every scheduled sync (platforms revise recent days, e.g. attribution). Default 3. */
  lookbackDays?: number;
  /** Days pulled on the first sync of a new connection. Default: lookbackDays. */
  backfillDays?: number;
  /** Does the connection need to be attached to a single app? */
  scope: 'app' | 'workspace';
  /** Validate credentials against the platform. Throw with a readable message on failure. */
  testConnection?(ctx: Omit<SyncContext<z.infer<CS>, z.infer<KS>>, 'range'>): Promise<void>;
  sync?(ctx: SyncContext<z.infer<CS>, z.infer<KS>>): Promise<SyncResult>;
  /** Throw ConnectorAuthError when the webhook is not authentic. */
  handleWebhook?(ctx: WebhookContext<z.infer<CS>, z.infer<KS>>): Promise<WebhookEvent[]>;
}

export type AnyConnector = ConnectorDefinition<z.ZodType, z.ZodType>;

export function defineConnector<CS extends z.ZodType, KS extends z.ZodType>(
  def: ConnectorDefinition<CS, KS>,
): ConnectorDefinition<CS, KS> {
  return def;
}

export class ConnectorError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'ConnectorError';
  }
}

export class ConnectorAuthError extends ConnectorError {
  constructor(message = 'Webhook authentication failed') {
    super(message, 401);
    this.name = 'ConnectorAuthError';
  }
}

/** Constant-time string comparison for webhook secrets. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export const silentLogger: Logger = { info() {}, warn() {}, error() {} };
