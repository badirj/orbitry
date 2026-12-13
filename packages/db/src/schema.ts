import {
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  name: text('name'),
  passwordHash: text('password_hash').notNull(),
  /** Google account id (OpenID 'sub') once the user signs in with Google. */
  googleSub: text('google_sub').unique(),
  /** Set once the person proves they own the email (a link we sent, a reset, or Google). */
  emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
  createdAt: createdAt(),
});

export const sessions = pgTable(
  'sessions',
  {
    /** sha256 of the session token; the raw token only lives in the cookie. */
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
);

export const workspaces = pgTable('workspaces', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  /** Billing plan. Plans only limit anything on the hosted service (ORBITRY_CLOUD). */
  plan: text('plan', { enum: ['free', 'pro', 'studio'] }).notNull().default('free'),
  /** Stripe subscription status: active, trialing, past_due, canceled... */
  billingStatus: text('billing_status'),
  billingInterval: text('billing_interval', { enum: ['month', 'year'] }),
  stripeCustomerId: text('stripe_customer_id').unique(),
  stripeSubscriptionId: text('stripe_subscription_id'),
  /** When the paid period ends (renews, or ends if cancelled). */
  planRenewsAt: timestamp('plan_renews_at', { withTimezone: true }),
  planCancelsAtPeriodEnd: boolean('plan_cancels_at_period_end').notNull().default(false),
  createdAt: createdAt(),
});

/** One-time password reset links. The raw token only lives in the email. */
/** One-time links that confirm an email address. id is sha256 of the token. */
export const emailVerifications = pgTable('email_verifications', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  email: text('email').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: createdAt(),
});

export const passwordResets = pgTable(
  'password_resets',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('password_resets_user_idx').on(t.userId)],
);

export const memberships = pgTable(
  'memberships',
  {
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role', { enum: ['owner', 'admin', 'member'] }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.userId] })],
);

export const invites = pgTable(
  'invites',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    role: text('role', { enum: ['admin', 'member'] }).notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('invites_workspace_idx').on(t.workspaceId)],
);

export const apps = pgTable(
  'apps',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    iosBundleId: text('ios_bundle_id'),
    iosAppStoreId: text('ios_app_store_id'),
    androidPackage: text('android_package'),
    iconUrl: text('icon_url'),
    /** Apple developer team id, for universal links (apple-app-site-association). */
    iosTeamId: text('ios_team_id'),
    /** SHA-256 signing certificate fingerprints, for Android App Links (assetlinks.json). */
    androidCertSha256: jsonb('android_cert_sha256').$type<string[]>().notNull().default([]),
    /** Publishable key the in-app SDK sends. Write-only: it can only report installs for this app. */
    ingestKey: text('ingest_key'),
    createdAt: createdAt(),
  },
  (t) => [index('apps_workspace_idx').on(t.workspaceId), uniqueIndex('apps_ingest_key_idx').on(t.ingestKey)],
);

/** Tracking links: /l/:slug sends users to the right store and remembers the click. */
export const links = pgTable(
  'links',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    appId: text('app_id')
      .notNull()
      .references(() => apps.id, { onDelete: 'cascade' }),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    /** Who sends the traffic: tiktok_bio, newsletter, influencer_anna... */
    source: text('source').notNull(),
    campaign: text('campaign').notNull().default(''),
    /** In-app path handed to the app on open or after install (Android), e.g. /paywall?offer=summer */
    deepLinkPath: text('deep_link_path'),
    /** Where desktop visitors go. Default: the App Store page. */
    fallbackUrl: text('fallback_url'),
    clicks: integer('clicks').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('links_slug_idx').on(t.slug), index('links_app_idx').on(t.appId)],
);

export const linkClicks = pgTable(
  'link_clicks',
  {
    id: text('id').primaryKey(),
    linkId: text('link_id')
      .notNull()
      .references(() => links.id, { onDelete: 'cascade' }),
    platform: text('platform', { enum: ['ios', 'android', 'other'] }).notNull(),
    installId: text('install_id'),
    createdAt: createdAt(),
  },
  (t) => [index('link_clicks_link_idx').on(t.linkId, t.createdAt)],
);

/** First opens reported by the SDK, with how each was attributed. One row per app and device. */
export const sdkInstalls = pgTable(
  'sdk_installs',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    appId: text('app_id')
      .notNull()
      .references(() => apps.id, { onDelete: 'cascade' }),
    /** IDFV on iOS, App Set ID on Android: never the advertising id. */
    deviceId: text('device_id').notNull(),
    platform: text('platform', { enum: ['ios', 'android'] }).notNull(),
    appVersion: text('app_version'),
    country: text('country'),
    matchType: text('match_type', { enum: ['link_click', 'play_referrer', 'apple_ads', 'organic'] }).notNull(),
    source: text('source').notNull(),
    campaign: text('campaign').notNull().default(''),
    clickId: text('click_id'),
    attribution: jsonb('attribution').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('sdk_installs_device_idx').on(t.appId, t.deviceId)],
);

/** SKAdNetwork postbacks copied to the developer endpoint by iOS. */
export const skanPostbacks = pgTable(
  'skan_postbacks',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
    appId: text('app_id').references(() => apps.id, { onDelete: 'cascade' }),
    transactionId: text('transaction_id').notNull(),
    version: text('version').notNull(),
    adNetworkId: text('ad_network_id').notNull(),
    /** source-identifier (SKAN 4) or campaign-id (SKAN 3). */
    sourceId: text('source_id'),
    fineValue: integer('fine_value'),
    coarseValue: text('coarse_value'),
    sequenceIndex: integer('sequence_index').notNull().default(0),
    redownload: text('redownload', { enum: ['yes', 'no'] }).notNull().default('no'),
    verified: text('verified', { enum: ['yes', 'no'] }).notNull(),
    raw: jsonb('raw').$type<Record<string, unknown>>().notNull(),
    receivedAt: createdAt(),
  },
  (t) => [uniqueIndex('skan_postbacks_tx_idx').on(t.transactionId, t.sequenceIndex)],
);

export const connections = pgTable(
  'connections',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    appId: text('app_id').references(() => apps.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    name: text('name').notNull(),
    /** AES-256-GCM encrypted JSON of the connector credentials. */
    credentialsEnc: text('credentials_enc').notNull(),
    config: jsonb('config').$type<Record<string, unknown>>().notNull().default({}),
    status: text('status', { enum: ['active', 'error', 'paused'] }).notNull().default('active'),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
    lastError: text('last_error'),
    createdAt: createdAt(),
  },
  (t) => [index('connections_workspace_idx').on(t.workspaceId)],
);

export const apiKeys = pgTable(
  'api_keys',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** First characters of the key, safe to display. */
    prefix: text('prefix').notNull(),
    keyHash: text('key_hash').notNull().unique(),
    scopes: text('scopes').array().notNull(),
    /** null = all apps of the workspace */
    appIds: text('app_ids').array(),
    createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    /** Name and version the MCP client sent in its last initialize, e.g. "claude-ai 0.1.0". */
    mcpClient: text('mcp_client'),
    mcpLastAt: timestamp('mcp_last_at', { withTimezone: true }),
    /** MCP tool calls made with this key. */
    mcpCalls: integer('mcp_calls').notNull().default(0),
    lastTool: text('last_tool'),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('api_keys_workspace_idx').on(t.workspaceId)],
);

/**
 * Long-format daily metrics: one row per (app, day, dimensions, metric).
 * Dimensions use sentinels instead of NULL so the unique index works for upserts:
 * platform 'all', country 'ZZ', campaign ''.
 */
export const dailyMetrics = pgTable(
  'daily_metrics',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    appId: text('app_id')
      .notNull()
      .references(() => apps.id, { onDelete: 'cascade' }),
    date: date('date', { mode: 'string' }).notNull(),
    platform: text('platform').notNull().default('all'),
    country: text('country').notNull().default('ZZ'),
    source: text('source').notNull(),
    campaignId: text('campaign_id').notNull().default(''),
    metric: text('metric').notNull(),
    value: doublePrecision('value').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('daily_metrics_uniq').on(
      t.appId,
      t.date,
      t.platform,
      t.country,
      t.source,
      t.campaignId,
      t.metric,
    ),
    index('daily_metrics_query_idx').on(t.workspaceId, t.metric, t.date),
  ],
);

/** Campaign metadata pulled from ad networks. Performance lives in daily_metrics (campaign_id = external_id). */
export const campaigns = pgTable(
  'campaigns',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    appId: text('app_id')
      .notNull()
      .references(() => apps.id, { onDelete: 'cascade' }),
    connectionId: text('connection_id')
      .notNull()
      .references(() => connections.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    externalId: text('external_id').notNull(),
    name: text('name').notNull(),
    status: text('status').notNull(),
    rawStatus: text('raw_status'),
    objective: text('objective'),
    dailyBudget: doublePrecision('daily_budget'),
    lifetimeBudget: doublePrecision('lifetime_budget'),
    platformUpdatedAt: timestamp('platform_updated_at', { withTimezone: true }),
    syncedAt: timestamp('synced_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('campaigns_uniq').on(t.connectionId, t.externalId),
    index('campaigns_app_idx').on(t.workspaceId, t.appId),
  ],
);

/** Per-workspace settings: guardrails for agent actions and the outbound notification hook. */
export const workspaceSettings = pgTable('workspace_settings', {
  workspaceId: text('workspace_id')
    .primaryKey()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  guardrails: jsonb('guardrails').$type<Record<string, unknown>>().notNull().default({}),
  /** Encrypted: Slack-compatible incoming webhook URL. */
  notifyWebhookEnc: text('notify_webhook_enc'),
  /** Posting schedule: IANA timezone and weekly slots ({ day: 0-6 (Sunday 0), time: 'HH:MM' }). */
  posting: jsonb('posting').$type<{ timezone: string; slots: { day: number; time: string }[] }>(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Every write an agent, a rule or a person asks for. Goes through guardrails, then either runs,
 * waits for a human, or is rejected. The row is the audit trail of the decision and the result.
 */
export const actionRequests = pgTable(
  'action_requests',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    appId: text('app_id').references(() => apps.id, { onDelete: 'cascade' }),
    connectionId: text('connection_id').references(() => connections.id, { onDelete: 'set null' }),
    kind: text('kind').notNull(),
    targetType: text('target_type'),
    targetId: text('target_id'),
    params: jsonb('params').$type<Record<string, unknown>>().notNull(),
    /** Human-readable before/after, e.g. { dailyBudget: [50, 75] } */
    diff: jsonb('diff').$type<Record<string, [unknown, unknown]>>().notNull().default({}),
    reason: text('reason'),
    status: text('status', {
      enum: ['pending', 'approved', 'rejected', 'executing', 'executed', 'failed', 'expired', 'canceled'],
    }).notNull(),
    /** Why guardrails decided what they decided. */
    policyNotes: jsonb('policy_notes').$type<string[]>().notNull().default([]),
    requestedByType: text('requested_by_type', { enum: ['user', 'api_key', 'system'] }).notNull(),
    requestedById: text('requested_by_id'),
    decidedBy: text('decided_by'),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    decisionNote: text('decision_note'),
    executedAt: timestamp('executed_at', { withTimezone: true }),
    result: jsonb('result'),
    error: text('error'),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('action_requests_ws_idx').on(t.workspaceId, t.status, t.createdAt)],
);

/** Automation rules: "if CPI > $4 over 3 days, pause". Their writes go through the approval queue. */
export const rules = pgTable(
  'rules',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    appId: text('app_id').references(() => apps.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    enabled: text('enabled', { enum: ['on', 'off'] }).notNull().default('on'),
    condition: jsonb('condition').$type<Record<string, unknown>>().notNull(),
    action: jsonb('action').$type<Record<string, unknown>>().notNull(),
    cooldownHours: doublePrecision('cooldown_hours').notNull().default(24),
    /** campaign id -> ISO time of the last trigger, for cooldowns */
    state: jsonb('state').$type<Record<string, string>>().notNull().default({}),
    lastEvaluatedAt: timestamp('last_evaluated_at', { withTimezone: true }),
    createdBy: text('created_by'),
    createdAt: createdAt(),
  },
  (t) => [index('rules_workspace_idx').on(t.workspaceId)],
);

/** Store reviews (App Store, Google Play) and our reply state. */
export const reviews = pgTable(
  'reviews',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    appId: text('app_id')
      .notNull()
      .references(() => apps.id, { onDelete: 'cascade' }),
    connectionId: text('connection_id')
      .notNull()
      .references(() => connections.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    externalId: text('external_id').notNull(),
    rating: integer('rating').notNull(),
    title: text('title'),
    body: text('body').notNull(),
    author: text('author'),
    territory: text('territory'),
    language: text('language'),
    appVersion: text('app_version'),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }).notNull(),
    replyBody: text('reply_body'),
    repliedAt: timestamp('replied_at', { withTimezone: true }),
    syncedAt: timestamp('synced_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('reviews_connection_external_idx').on(t.connectionId, t.externalId),
    index('reviews_app_idx').on(t.appId, t.reviewedAt),
  ],
);

/** Uploaded media (video, images) used in posts. Bytes live in Storage under storage_key. */
export const assets = pgTable(
  'assets',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    appId: text('app_id').references(() => apps.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    mimeType: text('mime_type').notNull(),
    kind: text('kind', { enum: ['video', 'image'] }).notNull(),
    size: integer('size').notNull(),
    sha256: text('sha256').notNull(),
    storageKey: text('storage_key').notNull(),
    createdBy: text('created_by'),
    createdAt: createdAt(),
  },
  (t) => [index('assets_workspace_idx').on(t.workspaceId, t.createdAt)],
);

/** A piece of content going to one or more channels. */
export const posts = pgTable(
  'posts',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    appId: text('app_id').references(() => apps.id, { onDelete: 'cascade' }),
    assetId: text('asset_id').references(() => assets.id, { onDelete: 'restrict' }),
    title: text('title'),
    caption: text('caption').notNull().default(''),
    status: text('status', { enum: ['draft', 'scheduled', 'publishing', 'published', 'partial', 'failed'] }).notNull(),
    scheduledAt: timestamp('scheduled_at', { withTimezone: true }),
    /** Where a draft sits on the calendar before it is scheduled. */
    plannedAt: timestamp('planned_at', { withTimezone: true }),
    createdBy: text('created_by'),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('posts_due_idx').on(t.status, t.scheduledAt), index('posts_workspace_idx').on(t.workspaceId, t.createdAt)],
);

export const postTargets = pgTable(
  'post_targets',
  {
    id: text('id').primaryKey(),
    postId: text('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    connectionId: text('connection_id')
      .notNull()
      .references(() => connections.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    options: jsonb('options').$type<Record<string, unknown>>().notNull().default({}),
    status: text('status', { enum: ['pending', 'publishing', 'processing', 'published', 'draft', 'queued', 'failed'] }).notNull(),
    externalId: text('external_id'),
    url: text('url'),
    error: text('error'),
    attempts: integer('attempts').notNull().default(0),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    /** Latest lifetime counters from the platform (views, likes, comments, shares, saves, reach, watchTimeSeconds). */
    metrics: jsonb('metrics').$type<PostMetrics>(),
    metricsAt: timestamp('metrics_at', { withTimezone: true }),
    commentsAt: timestamp('comments_at', { withTimezone: true }),
  },
  (t) => [uniqueIndex('post_targets_post_connection_idx').on(t.postId, t.connectionId)],
);

export interface PostMetrics {
  views?: number | null;
  reach?: number | null;
  likes?: number | null;
  comments?: number | null;
  shares?: number | null;
  saves?: number | null;
  watchTimeSeconds?: number | null;
}

/** Comments on published posts: the engagement inbox. */
export const comments = pgTable(
  'comments',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    postId: text('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    targetId: text('target_id')
      .notNull()
      .references(() => postTargets.id, { onDelete: 'cascade' }),
    connectionId: text('connection_id')
      .notNull()
      .references(() => connections.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    externalId: text('external_id').notNull(),
    author: text('author'),
    body: text('body').notNull(),
    likeCount: integer('like_count'),
    commentedAt: timestamp('commented_at', { withTimezone: true }).notNull(),
    replyBody: text('reply_body'),
    repliedAt: timestamp('replied_at', { withTimezone: true }),
    /** Marked done without a reply. */
    doneAt: timestamp('done_at', { withTimezone: true }),
    syncedAt: timestamp('synced_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('comments_connection_external_idx').on(t.connectionId, t.externalId),
    index('comments_workspace_time_idx').on(t.workspaceId, t.commentedAt),
  ],
);

/** Template video renders. Output lands in assets. */
export const videoRenders = pgTable(
  'video_renders',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    appId: text('app_id').references(() => apps.id, { onDelete: 'set null' }),
    template: text('template').notNull(),
    props: jsonb('props').$type<Record<string, unknown>>().notNull(),
    status: text('status', { enum: ['queued', 'rendering', 'done', 'failed'] }).notNull(),
    progress: doublePrecision('progress').notNull().default(0),
    assetId: text('asset_id').references(() => assets.id, { onDelete: 'set null' }),
    error: text('error'),
    createdBy: text('created_by'),
    createdAt: createdAt(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [index('video_renders_ws_idx').on(t.workspaceId, t.createdAt)],
);

/** Raw inbound events (webhooks). The unique index makes redeliveries no-ops. */
export const rawEvents = pgTable(
  'raw_events',
  {
    id: text('id').primaryKey(),
    connectionId: text('connection_id')
      .notNull()
      .references(() => connections.id, { onDelete: 'cascade' }),
    externalId: text('external_id').notNull(),
    type: text('type').notNull(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
    payload: jsonb('payload').notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('raw_events_uniq').on(t.connectionId, t.externalId)],
);

export const auditLog = pgTable(
  'audit_log',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    actorType: text('actor_type', { enum: ['user', 'api_key', 'system'] }).notNull(),
    actorId: text('actor_id'),
    action: text('action').notNull(),
    targetType: text('target_type'),
    targetId: text('target_id'),
    data: jsonb('data'),
    createdAt: createdAt(),
  },
  (t) => [index('audit_log_workspace_idx').on(t.workspaceId, t.createdAt)],
);


/** Replayed responses for Idempotency-Key requests (24 h). */
export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    /** sha256 of actor + key. */
    keyHash: text('key_hash').notNull(),
    /** method + path + body hash: reusing a key for a different request is an error. */
    fingerprint: text('fingerprint').notNull(),
    status: integer('status'),
    body: text('body'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('idempotency_keys_key_idx').on(t.keyHash), index('idempotency_keys_created_idx').on(t.createdAt)],
);

/** Apps you watch: their public ads are pulled from ad libraries (Meta, TikTok). */
export const competitors = pgTable(
  'competitors',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    /** Your app this competitor is benchmarked against (optional). */
    appId: text('app_id').references(() => apps.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    iconUrl: text('icon_url'),
    storeUrl: text('store_url'),
    iosAppStoreId: text('ios_app_store_id'),
    sellerName: text('seller_name'),
    category: text('category'),
    /** Keywords searched in ad libraries; the advertiser must match name or seller unless a page id is given. */
    searchTerms: jsonb('search_terms').$type<string[]>().notNull().default([]),
    advertiserIds: jsonb('advertiser_ids').$type<string[]>().notNull().default([]),
    countries: jsonb('countries').$type<string[]>().notNull().default([]),
    lastScannedAt: timestamp('last_scanned_at', { withTimezone: true }),
    lastError: text('last_error'),
    createdAt: createdAt(),
  },
  (t) => [index('competitors_workspace_idx').on(t.workspaceId)],
);

export const competitorAds = pgTable(
  'competitor_ads',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    competitorId: text('competitor_id')
      .notNull()
      .references(() => competitors.id, { onDelete: 'cascade' }),
    source: text('source').notNull(),
    externalId: text('external_id').notNull(),
    advertiserName: text('advertiser_name'),
    body: text('body'),
    title: text('title'),
    description: text('description'),
    snapshotUrl: text('snapshot_url'),
    media: jsonb('media').$type<{ videos: string[]; images: string[] }>().notNull().default({ videos: [], images: [] }),
    platforms: jsonb('platforms').$type<string[]>().notNull().default([]),
    languages: jsonb('languages').$type<string[]>().notNull().default([]),
    startedAt: timestamp('started_at', { withTimezone: true }),
    stoppedAt: timestamp('stopped_at', { withTimezone: true }),
    active: boolean('active').notNull().default(true),
    reach: integer('reach'),
    firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    /** In the swipe file. */
    savedAt: timestamp('saved_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('competitor_ads_unique_idx').on(t.competitorId, t.source, t.externalId),
    index('competitor_ads_workspace_idx').on(t.workspaceId, t.startedAt),
  ],
);

/** App Store keywords tracked for one of your apps, per storefront country. */
export const asoKeywords = pgTable(
  'aso_keywords',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    appId: text('app_id')
      .notNull()
      .references(() => apps.id, { onDelete: 'cascade' }),
    term: text('term').notNull(),
    country: text('country').notNull(),
    /** 0-100, from how established the top 10 results are (their rating counts). */
    difficulty: integer('difficulty'),
    /** Names of the top 3 results at the last check. */
    leaders: jsonb('leaders').$type<{ iosAppStoreId: string; name: string; iconUrl: string | null }[]>().notNull().default([]),
    lastCheckedAt: timestamp('last_checked_at', { withTimezone: true }),
    lastError: text('last_error'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('aso_keywords_unique_idx').on(t.appId, t.term, t.country), index('aso_keywords_workspace_idx').on(t.workspaceId)],
);

/** Daily search position of an app (yours or a competitor's) for a keyword. Null rank: not in the top results. */
export const asoRanks = pgTable(
  'aso_ranks',
  {
    keywordId: text('keyword_id')
      .notNull()
      .references(() => asoKeywords.id, { onDelete: 'cascade' }),
    date: date('date').notNull(),
    iosAppStoreId: text('ios_app_store_id').notNull(),
    rank: integer('rank'),
    /** How many results the store returned (we read the top 200). */
    results: integer('results').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.keywordId, t.date, t.iosAppStoreId] })],
);

/** Daily App Store listing snapshot of your apps and tracked competitors. */
export const storeSnapshots = pgTable(
  'store_snapshots',
  {
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    iosAppStoreId: text('ios_app_store_id').notNull(),
    country: text('country').notNull(),
    date: date('date').notNull(),
    name: text('name').notNull(),
    version: text('version'),
    rating: doublePrecision('rating'),
    ratingCount: integer('rating_count'),
    price: doublePrecision('price'),
    currency: text('currency'),
    releaseNotes: text('release_notes'),
    versionReleasedAt: timestamp('version_released_at', { withTimezone: true }),
    iconUrl: text('icon_url'),
    screenshotUrls: jsonb('screenshot_urls').$type<string[]>().notNull().default([]),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.iosAppStoreId, t.country, t.date] })],
);

/** What changed on a store listing: new version, rating move, price, name or screenshots. */
export const storeEvents = pgTable(
  'store_events',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    iosAppStoreId: text('ios_app_store_id').notNull(),
    country: text('country').notNull(),
    appName: text('app_name').notNull(),
    kind: text('kind', { enum: ['version', 'rating', 'price', 'name', 'screenshots', 'reviews'] }).notNull(),
    fromValue: text('from_value'),
    toValue: text('to_value'),
    detail: text('detail'),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('store_events_workspace_idx').on(t.workspaceId, t.at)],
);

/**
 * Things Orbitry noticed on its own: metric anomalies, creative fatigue, stale sources.
 * dedupeKey makes detection idempotent (one insight per app, metric and day).
 */
export const insights = pgTable(
  'insights',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    appId: text('app_id').references(() => apps.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(), // anomaly | fatigue | stale | goal
    severity: text('severity').notNull(), // good | info | warn | bad
    title: text('title').notNull(),
    body: text('body').notNull(),
    metric: text('metric'),
    data: jsonb('data').$type<Record<string, unknown>>().notNull().default({}),
    dedupeKey: text('dedupe_key').notNull(),
    status: text('status').notNull().default('new'), // new | seen | dismissed
    detectedAt: timestamp('detected_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('insights_dedupe_idx').on(t.workspaceId, t.dedupeKey), index('insights_workspace_idx').on(t.workspaceId, t.detectedAt)],
);

/** Weekly growth reports, one per workspace and week (Monday start). */
export const reports = pgTable(
  'reports',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    periodFrom: text('period_from').notNull(),
    periodTo: text('period_to').notNull(),
    data: jsonb('data').$type<Record<string, unknown>>().notNull(),
    narrative: jsonb('narrative').$type<Record<string, unknown> | null>(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('reports_period_idx').on(t.workspaceId, t.periodFrom)],
);

/**
 * Monthly targets. Each goal repeats every calendar month: "at least" for growth numbers,
 * "at most" for budgets and cost caps. appId null means the whole workspace.
 */
export const goals = pgTable(
  'goals',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    appId: text('app_id').references(() => apps.id, { onDelete: 'cascade' }),
    metric: text('metric').notNull(), // revenue | installs | trials_started | new_subscriptions | spend | roas | cpi
    target: doublePrecision('target').notNull(),
    direction: text('direction').notNull(), // at_least | at_most
    createdBy: text('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('goals_workspace_idx').on(t.workspaceId)],
);
