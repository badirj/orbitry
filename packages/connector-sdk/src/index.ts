import type { z } from 'zod';
import type { MetricPoint } from './metrics';

export * from './metrics';
export * from './errors';
export * from './helpers';
export * from './conformance';

export type Capability =
  | 'read:metrics'
  | 'read:campaigns'
  | 'write:campaigns'
  | 'publish:content'
  | 'read:reviews'
  | 'read:insights'
  | 'read:comments'
  | 'read:ad_library'
  | 'webhooks';

export type ConnectorCategory = 'ads' | 'stores' | 'analytics' | 'attribution' | 'revenue' | 'publishing' | 'other';

export const CAPABILITIES: Capability[] = ['read:metrics', 'read:campaigns', 'write:campaigns', 'publish:content', 'read:reviews', 'read:insights', 'read:comments', 'read:ad_library', 'webhooks'];
export const CATEGORIES: ConnectorCategory[] = ['ads', 'stores', 'analytics', 'attribution', 'revenue', 'publishing', 'other'];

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

/** A store review. Dates are ISO timestamps. */
export interface ReviewRecord {
  externalId: string;
  rating: number;
  title?: string | null;
  body: string;
  author?: string | null;
  territory?: string | null;
  language?: string | null;
  appVersion?: string | null;
  createdAt: string;
  /** The developer reply currently shown in the store, if any. */
  reply?: { body: string; updatedAt?: string | null } | null;
}

export interface ReviewActions<C, K> {
  /** Post or replace the developer reply. */
  reply(ctx: ActionContext<C, K>, input: { reviewId: string; text: string }): Promise<void>;
  /** Store limit on reply length. */
  maxReplyLength: number;
}

export interface SyncResult {
  reviews?: ReviewRecord[];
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

export interface ActionContext<C, K> {
  credentials: C;
  config: K;
  fetch: typeof fetch;
  logger: Logger;
  signal?: AbortSignal;
  /** Persist rotated credentials (e.g. a refresh token the platform replaced). Merged into the stored ones. */
  saveCredentials?(partial: Partial<C>): Promise<void>;
}

/** A media file handed to a publisher. */
export interface PublishAsset {
  name: string;
  mimeType: string;
  size: number;
  kind: 'video' | 'image';
  /** Short-lived public URL (for platforms that pull media, e.g. Instagram). */
  url: string;
  read(): Promise<Uint8Array>;
}

export interface PublishInput {
  caption: string;
  title?: string | null;
  asset?: PublishAsset | null;
  /** Per-target options, validated by the publisher's optionsSchema. */
  options: Record<string, unknown>;
}

export interface PublishResult {
  /** published: live; processing: platform still working (checkStatus later);
   *  draft: sent to the creator's drafts/inbox; queued: accepted by an external scheduler. */
  status: 'published' | 'processing' | 'draft' | 'queued';
  externalId: string;
  url?: string | null;
}

export type PublishStatus = PublishResult | { status: 'failed'; externalId: string; error: string };

/** Lifetime counters of one published post. Leave out what the platform does not report. */
export interface PostInsight {
  externalId: string;
  views?: number | null;
  reach?: number | null;
  likes?: number | null;
  comments?: number | null;
  shares?: number | null;
  saves?: number | null;
  watchTimeSeconds?: number | null;
}

/** A comment on one of the account's posts. */
export interface CommentRecord {
  externalId: string;
  /** Comment this one answers (threads). */
  parentExternalId?: string | null;
  author?: string | null;
  text: string;
  likeCount?: number | null;
  createdAt: string;
  /** Written by the connected account itself (its own replies). */
  mine?: boolean;
}

export interface CommentActions<C, K> {
  /** Comments on a post, newest first. `since`: only comments after this ISO time, when the platform can filter. */
  list(ctx: ActionContext<C, K>, input: { postExternalId: string; since?: string | null }): Promise<CommentRecord[]>;
  reply(ctx: ActionContext<C, K>, input: { postExternalId: string; commentId: string; text: string }): Promise<{ externalId: string }>;
  maxReplyLength: number;
}

export interface Publisher<C, K> {
  media: ('video' | 'image' | 'text')[];
  optionsSchema?: z.ZodType;
  publish(ctx: ActionContext<C, K>, input: PublishInput): Promise<PublishResult>;
  checkStatus?(ctx: ActionContext<C, K>, externalId: string): Promise<PublishStatus>;
  /** Counters for published posts (up to 50 ids per call). Capability read:insights. */
  insights?(ctx: ActionContext<C, K>, externalIds: string[]): Promise<PostInsight[]>;
  /** Read and answer comments. Capability read:comments. */
  comments?: CommentActions<C, K>;
}

/**
 * Writes against an ad network. Orbitry calls these only after guardrails and, when required,
 * a human approval. Amounts are USD; the connector converts to the account currency.
 */
/** A new app-install campaign with one ad. Platforms create it PAUSED; resuming goes through guardrails. */
export interface NewCampaignSpec {
  name: string;
  platform: 'ios' | 'android';
  /** App Store / Play Store URL of the promoted app. */
  storeUrl: string;
  countries: string[];
  dailyBudgetUsd: number;
  creative: {
    asset: PublishAsset;
    primaryText: string;
    headline?: string | null;
  };
  /** Platform-specific extras (e.g. Meta page id, app id), validated by the connector. */
  options: Record<string, unknown>;
}

export interface CreatedCampaign {
  campaign: CampaignRecord;
  /** Ids of everything created, for the audit trail and cleanup. */
  created: Record<string, string>;
}

/** One ad of your own account, with performance for the requested days. Money in USD. */
export interface AdRecord {
  externalId: string;
  name: string;
  campaignId: string;
  adsetId?: string | null;
  status: 'active' | 'paused' | 'archived' | 'other';
  thumbnailUrl?: string | null;
  body?: string | null;
  title?: string | null;
  spend: number;
  impressions: number;
  clicks: number;
  installs: number;
}

/** A public ad from a transparency library (Meta Ad Library, TikTok Commercial Content Library). */
export interface LibraryAd {
  externalId: string;
  advertiserId?: string | null;
  advertiserName?: string | null;
  body?: string | null;
  title?: string | null;
  description?: string | null;
  /** Page that renders the ad as people saw it. */
  snapshotUrl?: string | null;
  videoUrls?: string[];
  imageUrls?: string[];
  platforms?: string[];
  languages?: string[];
  startedAt?: string | null;
  stoppedAt?: string | null;
  active: boolean;
  /** People reached, when the library discloses it (EU reach on Meta, a lower bound on TikTok). */
  reach?: number | null;
}

export interface AdLibrarySearch {
  /** Keyword search (advertiser or app name works best). */
  terms?: string | null;
  /** Platform advertiser ids (Meta page ids). */
  advertiserIds?: string[];
  /** ISO alpha-2. Libraries only disclose commercial ads shown in the EU/UK, so EU countries return most. */
  countries: string[];
  activeOnly?: boolean;
  /** Only ads delivered since this ISO date. */
  since?: string | null;
  limit?: number;
}

/** Read public competitor ads. Capability read:ad_library. */
export interface AdLibrary<C, K> {
  search(ctx: ActionContext<C, K>, input: AdLibrarySearch): Promise<LibraryAd[]>;
}

export interface CampaignActions<C, K> {
  /** Your own ads with performance over [since, until] (YYYY-MM-DD). */
  listAds?(ctx: ActionContext<C, K>, input: { campaignId?: string | null; since: string; until: string }): Promise<AdRecord[]>;
  setAdStatus?(ctx: ActionContext<C, K>, input: { adId: string; status: 'active' | 'paused' }): Promise<void>;
  createCampaign?(ctx: ActionContext<C, K>, spec: NewCampaignSpec): Promise<CreatedCampaign>;
  /** Options schema for createCampaign (shown to agents and the dashboard). */
  createOptionsSchema?: z.ZodType;
  setStatus?(ctx: ActionContext<C, K>, input: { campaignId: string; status: 'active' | 'paused' }): Promise<void>;
  setDailyBudget?(
    ctx: ActionContext<C, K>,
    input: { campaignId: string; dailyBudgetUsd: number },
  ): Promise<{ dailyBudgetUsd: number; localAmount: number; currency: string }>;
}

export interface ConnectorDefinition<CS extends z.ZodType = z.ZodType, KS extends z.ZodType = z.ZodType> {
  id: string;
  name: string;
  description: string;
  /** Marketplace shelf. Default: other. */
  category?: ConnectorCategory;
  /** Who maintains it (community connectors). */
  author?: string;
  /** Connector version (community connectors: the npm package version). */
  version?: string;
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
  /** Scheduled syncs run at most this often (report APIs with daily quotas or daily files). */
  minSyncIntervalMinutes?: number;
  /** Does the connection need to be attached to a single app? */
  scope: 'app' | 'workspace';
  /** Validate credentials against the platform. Throw with a readable message on failure. */
  testConnection?(ctx: Omit<SyncContext<z.infer<CS>, z.infer<KS>>, 'range'>): Promise<void>;
  sync?(ctx: SyncContext<z.infer<CS>, z.infer<KS>>): Promise<SyncResult>;
  campaignActions?: CampaignActions<z.infer<CS>, z.infer<KS>>;
  reviewActions?: ReviewActions<z.infer<CS>, z.infer<KS>>;
  publisher?: Publisher<z.infer<CS>, z.infer<KS>>;
  adLibrary?: AdLibrary<z.infer<CS>, z.infer<KS>>;
  /** Throw ConnectorAuthError when the webhook is not authentic. */
  handleWebhook?(ctx: WebhookContext<z.infer<CS>, z.infer<KS>>): Promise<WebhookEvent[]>;
}

export type AnyConnector = ConnectorDefinition<z.ZodType, z.ZodType>;

export function defineConnector<CS extends z.ZodType, KS extends z.ZodType>(
  def: ConnectorDefinition<CS, KS>,
): ConnectorDefinition<CS, KS> {
  return def;
}

/** Constant-time string comparison for webhook secrets. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export const silentLogger: Logger = { info() {}, warn() {}, error() {} };
