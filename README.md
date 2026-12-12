# ◎ Orbitry

**The open-source growth OS for mobile apps. Agent-ready.**

Orbitry puts your whole app lifecycle in one place (store metrics, subscription revenue, ad spend, campaigns and short-form video) and exposes it to AI agents through MCP and scoped API keys. Self-host it with your own platform credentials, or use the hosted version (coming later).

> Status: **early (Phase 1)**. Auth, workspaces, apps, encrypted connections, eight connectors (stores, ad networks, RevenueCat, AppsFlyer), unified daily metrics with ROAS/CAC, campaign performance, an audit log, scoped API keys and an MCP server. Campaign writes with approval gates and content publishing come next. See the [roadmap](docs/PLAN.md#8-yol-haritası).

> **What works today, and what each part needs:** see [docs/FEATURES.md](docs/FEATURES.md).

## Why

A small app team juggles App Store Connect, Play Console, RevenueCat, an MMP, Meta, Google and Apple Ads, TikTok and a social scheduler. Nobody sees *spend → install → trial → paid* on one screen, and agents can only reach one piece at a time. Orbitry normalizes everything into one metrics model and lets your agent read it, and later act on it with approval gates and budget caps.

## Quick start (local, no Docker)

In development the sign-in page has a **Try the demo account** button. It signs you in to a shared demo workspace without a password. It is always off when `NODE_ENV=production`; you can also turn it off with `ORBITRY_DEMO_LOGIN=false`.

```bash
npm install
npm run dev          # API on :4000, embedded PGlite database in ./.data
npm run dev:web      # dashboard on :3000 (in a second terminal)
```

Open http://localhost:3000, create the first account, add an app and connect RevenueCat.

No Postgres is needed for local use: without `DATABASE_URL`, Orbitry uses an embedded [PGlite](https://pglite.dev) database. A dev encryption key is generated in `.data/secret.key`.

## Self-host with Docker

```bash
cp .env.example .env    # set ORBITRY_SECRET_KEY (32 random bytes, hex)
docker compose up -d    # Postgres + API (:4000) + dashboard (:3000)
```

For video templates, build with `--build-arg WITH_VIDEO=true`, which installs the Chrome libraries, and set `ORBITRY_VIDEO=remotion`.

## Connect an agent (MCP)

Create an API key under **API keys & MCP** in the dashboard, pick its scopes, then:

```bash
claude mcp add --transport http orbitry http://localhost:4000/mcp \
  --header "Authorization: Bearer orb_..."
```

Any MCP client that speaks Streamable HTTP works. A key only sees the tools its scopes allow:

| Tool | Scope |
|---|---|
| `whoami` | any |
| `list_apps` | `apps:read` |
| `get_app_overview`, `query_metrics`, `list_metrics` | `metrics:read` |
| `list_campaigns` | `campaigns:read` |
| `list_connections`, `list_connectors` | `connections:read` |
| `sync_connection` | `sync:run` |
| `pause_campaign`, `resume_campaign`, `set_campaign_budget`, `create_rule`, `cancel_action_request` | `campaigns:write` |
| `list_rules`, `preview_rule` | `campaigns:read` |
| `list_action_requests` | `campaigns:read`, `reviews:read` or `content:read` |
| `list_reviews` / `reply_to_review` | `reviews:read` / `reviews:write` |
| `list_assets`, `list_posts` / `create_post`, `publish_post` | `content:read` / `content:write` |
| `list_video_templates`, `list_video_renders` / `render_video` | `content:read` / `content:write` |
| `create_campaign` | `campaigns:write` |
| `get_calendar`, `get_post_performance`, `list_comments` / `queue_post`, `reply_to_comment` | `content:read` / `content:write` |
| `draft_captions` (only when the AI assistant is on) | `content:write` |
| `list_campaign_ads` / `pause_ad`, `resume_ad` | `campaigns:read` / `campaigns:write` |
| `list_competitors`, `get_competitor_ads`, `find_competitor_apps`, `competitor_creative_brief` (AI) / `track_competitor` | `intel:read` / `intel:write` |
| `get_keyword_ranks`, `get_store_changes`, `suggest_keywords` (AI) / `track_keywords` | `intel:read` / `intel:write` |

Keys can also be limited to specific apps. Every write is recorded in the audit log.

### Writes go through guardrails

Agents never change a platform directly. Every write (pause, resume, budget, review reply, post) becomes an **action request**, and the workspace guardrails decide:

- **reject**: over a hard limit, for everyone. Defaults: $1,000/day per campaign, +50% per change.
- **pending**: waits in **Approvals** for an owner or admin. By default this covers agent and rule writes that add spend, plus agent posts and review replies. Pending requests expire after 72h, and hard limits are checked again when someone approves.
- **execute**: runs right away. This covers pauses and budget cuts, and owners acting in the dashboard.

Try `dryRun: true` to see the decision without recording anything. **Rules** ("if CPI > $4 over 3 days with $20+ spend, pause") run hourly after syncs and use the same path. Approval requests, failures and rule alerts can go to a Slack-compatible webhook.

For a local stdio server that reads the database directly: `ORBITRY_API_KEY=orb_... ORBITRY_SECRET_KEY=... npm run mcp:stdio`.

## Try it in one click

On a fresh install, the Home screen offers **Try it with sandbox data**. It creates a demo app on the built-in `sandbox` connector, which provides 60 days of realistic installs, revenue, trials, active users and three ad campaigns.

Everything is fake and deterministic. Pausing and budget changes take effect, and publishing succeeds instantly. To test failure handling, set `options.simulate` to `failed` or `processing`. Use the sandbox to demo Orbitry or to build against the API without real accounts.

## Content calendar and queue

- **Posting slots:** set them per workspace, in its timezone, for example weekdays at 09:00 and 18:00.
- **Queue:** "Add to queue" (REST `POST /v1/posts/:id/queue`, MCP `queue_post`) puts a draft in the next free slot and asks to publish it then. The request goes through guardrails and approvals like any other write.
- **Calendar:** drag posts between days and slots, with mouse or touch. Drafts move freely. Approved posts can be rescheduled.
- **Pending approvals:** a pending approval follows the post when you move it.

## Post analytics and the comments inbox

The worker pulls counters for posts published in the last 90 days (at most hourly) and new comments (every 15 minutes). The counters are views, reach, likes, comments, shares, saves and watch time. What you get per platform:

| Platform | Counters | Comments |
| --- | --- | --- |
| YouTube | views, likes, comments | read and reply |
| Instagram | likes and comments; views, reach, saves and shares need `instagram_manage_insights` | read and reply (needs `instagram_manage_comments`) |
| TikTok | views, likes, comments, shares (needs the `video.list` scope) | no API |
| Sandbox | all, aging realistically | fake comments |

Where to find it:
- **Performance** ranks posts by views, engagement rate (interactions per view), likes, comments or shares.
- **Inbox** collects comments from every platform. Reply, mark as done, or reopen.

A reply is public speech in your name, so it is the `comment.reply` action and goes through guardrails like any other write. By default an agent's reply waits for approval. Comment text comes from strangers: the MCP tool descriptions tell agents to treat it as data.

## AI assistant (optional)

Set `ANTHROPIC_API_KEY` on the server and Orbitry's assistant turns on. It runs on Claude Opus 5.5; change the model with `ORBITRY_AI_MODEL`.

- **Write with AI** (Content page): turns a one-line brief into three caption options, each with a different angle. It reads your best-performing posts first, so it learns what works for your audience. It also avoids your recent hooks and respects each platform's limits.
- **Draft reply** (Inbox): writes a reply to a comment or store review in the commenter's language, and labels the comment (question, complaint, spam…). You edit it and send it yourself, so the guardrails still apply.

Comment and review text is fenced off as untrusted data in the prompt, and the assistant never posts anything itself. If Claude declines a request, a server-side fallback retries it on another model. Without a key, the AI features are hidden and everything else works.

## Competitor ad intelligence

See every ad your competitors run, the way paid tools like Foreplay, AppGrowing or SocialPeta do, from the platforms' own public ad libraries.

1. **Find competitors by app type.** Pick one of your apps (or type keywords like "habit tracker"). Orbitry asks the App Store for apps in the same category that rank for the same words, and sorts them by number of ratings. Track one with a click.
2. **Connect an ad library.**
   - **Meta Ad Library** is free and needs a Facebook account that confirmed its identity at facebook.com/ads/library/api.
   - **TikTok Ad Library** needs an approved Commercial Content API research client.
   - The **Sandbox** connection shows realistic demo ads.
3. **Read the feed.** The **Competitors** page lists their ads with copy, platforms, start date and reach where the library discloses it. The feed is sorted by how long each ad has been running. An ad that is still running after 30+ days is very likely profitable, so it gets a 🏆 **Winner** badge. Filter by winners, active ads, platform or text; save ads to a **swipe file**; see each competitor's launch cadence.
4. **Creative brief** (with the AI assistant on): Claude reads the longest-running ads. It returns the angles they bet on, the gaps nobody covers, and five ad ideas for your app. Ad text is fenced as untrusted data.

The worker rescans every competitor twice a day. Keyword hits from unrelated advertisers are dropped: an ad is kept only when its advertiser matches the competitor's name or seller, or a tracked page id.

Limits come from the libraries themselves. They disclose commercial ads only where the law requires it: the EU and UK for Meta; the EEA, Switzerland and UK for TikTok. There is no spend data for commercial ads, and TikTok covers one year back.

Your own campaigns go one level deeper too: expand a campaign on the app page to see each ad's spend, installs, CPI and CTR. The best and worst CPIs are flagged. You can pause or resume a single ad (`ad.pause` / `ad.resume`, same guardrails as campaigns). Available for Meta Ads and the sandbox.

## Getting started in the dashboard

1. **Onboarding.** After the first sign-in, Orbitry opens a three-step setup:
   - Find your app on the App Store. The name, icon and store id are filled in for you. Android-only and unreleased apps can be added by hand.
   - Pick your data sources from a logo grid.
   - Connect an AI agent.

   "Just exploring" loads 60 days of sandbox data instead.
2. **App switcher.** The switcher in the top-left picks the app you are working on. Home, App Store and Competitors follow it, and "All apps" shows everything together.
3. **AI agents.** Pick Claude Code, Claude Desktop, Cursor or another MCP client, and choose read-only or read-and-propose access. You get a ready-to-paste command or config with a new key. The page watches for the agent's first handshake. It then lists each connected client: name and version, when it was last seen, how many tool calls it made and the last tool it used.

## App Store optimization (ASO)

The **App Store** page tracks where you rank in App Store search.

1. **Link your app to its listing.** Search the App Store by name and pick yours.
2. **Track keywords per storefront**, for example "habit tracker" in US or DE. Ranks are checked when you add a keyword, then once a day. For each keyword you see:
   - your position in the top 200, and its move over 7 days;
   - a 30-day trend;
   - a 0–100 difficulty score, based on how established the top 10 apps are;
   - the top 3 apps;
   - where your tracked competitors rank. A competitor that ranks above you is flagged.
3. **Suggest keywords** (with the AI assistant on): Claude reads your listing and your competitors, then proposes searches across category, feature, problem and long-tail terms. Tap one to track it.
4. **Listings and store changes.** Orbitry takes a daily snapshot of your apps' and your competitors' listings in the US storefront. Listings sit side by side with rating, rating count, new ratings this week, version and price. A timeline records new versions with release notes, rating moves, price changes, renames and new screenshots.

The data comes from Apple's public iTunes Search and Lookup APIs, so no key is needed. Search popularity is not public, so Orbitry does not invent it. Google Play has no public search API, and is not covered.

## Safe retries: Idempotency-Key

Send `Idempotency-Key: <unique string>` on any write. A retry with the same key gets the original response back, with the header `Idempotent-Replayed: true`. Reusing the key for a different request returns `409`. Keys are kept for 24 hours.

This makes it safe for agents and job runners to retry a "create campaign" or "publish" after a timeout.

## Install attribution (MMP-lite)

Orbitry can attribute first opens itself, without an outside MMP, advertising ids or fingerprinting:

- **Android:** the Play Install Referrer. Orbitry links (`/l/:slug`) put a click id in it, so the match is exact. Google Ads and UTM sources are read too.
- **Apple Ads:** the AdServices token, checked with Apple's attribution API.
- **Other iOS networks:** SKAdNetwork. Apple sends copies of the postbacks to `/.well-known/skadnetwork/report-attribution/`. Orbitry verifies Apple's signature and counts each winning first postback once, as `skan_installs`.
- **Deep links:** Orbitry serves `apple-app-site-association` and `assetlinks.json`. Links hand the in-app path to the app when it is already installed. On Android, a fresh install also gets the path.

Installs land as `attributed_installs`, grouped by source `orbitry:<source>`. Each app gets a publishable SDK key on its page. The SDKs are in [`sdks/`](sdks/README.md).

## Video templates (optional)

`@orbitry/video` renders template videos with [Remotion](https://www.remotion.dev): an app promo (hook, features over your screen recording, call to action) and a store-review quote. Each hook or quote variant becomes its own MP4 in the asset library. From there it goes to a post or a new campaign.

It is **off by default** because Remotion is not open source. It is free for individuals and companies of up to 3 people; larger companies need a [Remotion company license](https://www.remotion.dev/license). To turn it on:

```bash
ORBITRY_VIDEO=remotion npm run dev   # the first render downloads Chrome Headless Shell (~130 MB)
npm run video:smoke                  # renders both templates to .data/renders
```

Renders run one at a time in the API process. Library media reaches the renderer through signed URLs, so `ORBITRY_PUBLIC_URL` must be reachable from the server itself.

## REST API

Same scopes, same key: `Authorization: Bearer orb_...`.

```
GET  /v1/apps                     POST /v1/apps
GET  /v1/apps/:id/overview?days=7
GET  /v1/metrics?metrics=revenue,trials_started&from=2026-11-01&to=2026-11-30&groupBy=date,platform
POST /v1/metrics/query
GET  /v1/campaigns?appId=...&days=7&status=active
GET  /v1/connectors               GET/POST /v1/connections
POST /v1/connections/:id/sync
PATCH /v1/connections/:id         (rotate credentials, pause)
POST /v1/actions                  {kind, params, reason, dryRun}   kinds: campaign.pause, campaign.resume,
                                  campaign.set_budget, ad.pause, ad.resume, review.reply, comment.reply, content.publish
GET  /v1/actions?status=pending   POST /v1/actions/:id/approve|reject|cancel
GET/POST /v1/rules                GET /v1/rules/:id/preview
GET/PATCH /v1/settings            (guardrails, notification webhook)
GET  /v1/reviews?maxRating=2&unanswered=true
POST /v1/assets (multipart file)  GET/POST /v1/posts   POST /v1/posts/:id/publish {scheduledAt?}
GET  /v1/home                     GET /v1/calendar?from&to   PUT /v1/calendar/posting
POST /v1/posts/:id/queue          POST /v1/posts/:id/move {at}
GET  /v1/insights/posts?days&sort POST /v1/posts/:id/refresh
GET  /v1/comments?status=open     POST /v1/comments/:id/reply {text}   POST /v1/comments/:id/done {done}
GET  /v1/ai                       POST /v1/ai/captions {brief, appId, platforms, tone}   POST /v1/ai/reply {commentId|reviewId}
GET  /v1/campaigns/:id/ads?days   POST /v1/campaigns/:id/ads/:adId/pause|resume
GET  /v1/intel/suggest?appId&term GET /v1/intel/lookup?q    GET/POST /v1/competitors   PATCH/DELETE /v1/competitors/:id
POST /v1/competitors/scan         POST /v1/competitors/:id/scan   GET /v1/intel/activity?days
GET  /v1/intel/ads?competitorId&status&winners&saved&platform&q&sort=longest|newest|reach
POST /v1/intel/ads/:id/save {saved}   POST /v1/ai/competitor-brief {competitorIds, appId}
GET  /v1/aso/keywords?appId&country&days   POST /v1/aso/keywords {appId, terms, country}   DELETE /v1/aso/keywords/:id
POST /v1/aso/refresh {appId}      GET /v1/aso/listings   GET /v1/aso/events   POST /v1/ai/keywords {appId, country}
GET  /v1/links  POST /v1/links    GET /v1/apps/:id/sdk    GET /v1/apps/:id/installs
GET  /v1/video/templates          POST /v1/video/renders {template, props, assets, variants}
GET  /v1/members                  POST /v1/invites
GET  /v1/audit-log
POST /webhooks/:connectionId      (inbound, authenticated by the connector)
GET  /media/:id?exp&sig           (signed, expiring media links for platforms that pull files)
```

## Layout

```
apps/
  api/        Hono REST API, auth, webhooks, mounts MCP at /mcp
  mcp/        MCP server (Streamable HTTP + stdio)
  worker/     sync scheduler (embedded in the API by default)
  web/        Next.js dashboard
packages/
  core/           domain services: auth, apps, API keys, connections, metrics, sync, audit
  db/             Drizzle schema + migrations (Postgres or PGlite)
  connector-sdk/  the connector interface + canonical metric catalogue (MIT)
  registry/       connectors bundled with this repo
  connectors/     one package per platform (MIT)
```

## Connectors

| Connector | Data | Credentials |
|---|---|---|
| **App Store Connect** | first-time downloads (`installs`) and redownloads per country, daily | API key (Sales and Reports role): issuer id, key id, .p8; vendor number and the app's Apple ID |
| **Google Play** | installs and uninstalls per country, daily | Service account JSON invited in Play Console with bulk report access; the `pubsite_prod_rev_…` bucket and package name |
| **RevenueCat** | trials, conversions, subscriptions, refunds, revenue (webhooks); MRR, active subs (sync) | Secret API key + project id; webhook pointed at the URL in the dashboard |
| **Meta Ads** | spend, impressions, clicks, `ad_installs` per campaign and country; campaign status and budgets; per-ad performance and pausing single ads | Token with `ads_read` (System User) + ad account id. No App Review for your own account |
| **Google Ads** | cost, impressions, clicks, `ad_installs` (DOWNLOAD conversions) per campaign; status and budgets | OAuth client id/secret + refresh token (adwords scope), customer id, optional manager id. No developer token since Sep 2026 |
| **Apple Ads** *(beta)* | spend, impressions, taps, `ad_installs` per campaign (iOS); status and budgets | Apple Ads API client id, team id, key id, EC private key; ad account id. Uses the Platform API v1 (v5 sunsets 26 Jan 2027) |
| **TikTok Ads** | spend, impressions, clicks, `ad_installs` per campaign; status and budgets | Business API access token + advertiser id |
| **AppsFlyer** | `attributed_installs` per media source and campaign | API token V2 (Pull API enabled) + app id |
| **Adjust** | `attributed_installs` per network, campaign, country, OS | API token + app token |
| **PostHog** | `active_users` (daily), `sessions` per platform and country (HogQL) | Personal API key (query:read), project id, host; optional event filter when a project holds several apps |
| **Amplitude** | `active_users`, `new_users` (daily) | Project API key + secret key, US/EU region |
| **GA4 / Firebase** | `active_users`, `new_users`, `sessions` per platform and country | Service account JSON (Viewer on the property), property id, optional stream name |
| **YouTube** | publish videos / Shorts; views, likes, comments; read and answer comments | OAuth client id/secret + refresh token (youtube.upload; add youtube.force-ssl for stats and comments). Unverified API projects upload as private |
| **Instagram** | publish Reels and images; post insights; read and answer comments | Token with instagram_content_publish + IG user id. Needs `ORBITRY_PUBLIC_URL` reachable from the internet (Meta downloads the file) |
| **TikTok (posting)** | send videos to the creator's inbox (default) or post directly; post stats (video.list scope) | Content Posting API app: client key/secret + creator refresh token. Direct posts need TikTok's audit, otherwise private only |
| **Postiz** | hand posts to Postiz (X, LinkedIn, Threads, Bluesky, Pinterest, …) | Postiz API key, channel (integration) id; cloud or self-hosted |
| **Meta Ad Library** | competitors' Facebook and Instagram ads: copy, start/stop dates, platforms, EU reach | User access token of an identity-confirmed account (facebook.com/ads/library/api). Commercial ads only where they reached the EU/UK |
| **TikTok Ad Library** | competitors' TikTok ads: videos, first/last shown, reach band | Commercial Content API research client key + secret. EEA, Switzerland and UK only, one year back |

Ad networks with writes: Meta (status; campaign-level budgets), Google Ads (status; non-shared budgets), TikTok (status, budget). Apple Ads is read-only until verified. App Store Connect (key with Customer Support role) and Google Play ("Reply to reviews" permission) also pull reviews and post replies; Google Play only exposes the last 7 days of reviews.

**Three install numbers, never added together:** `installs` come from the stores and are the total; `ad_installs` are what each ad network claims for its own campaigns; `attributed_installs` are the MMP's view per media source. Store totals and network claims usually disagree, which is the point of seeing them side by side.

Money is stored in USD. Ad accounts billed in another currency need `fxRateToUsd` in the connection config (Orbitry refuses to guess a rate). Ad networks re-pull the last 7 days on every sync because they keep attributing installs; first syncs backfill 30 days. Report-file sources (App Store, Play, AppsFlyer) sync a few times a day at most.

Verified only against recorded/fake API responses so far: Apple Ads (beta), TikTok's install metric name (configurable via `installMetric`), and Google Play column names. Please open an issue with a redacted sample if numbers look off.

## Community connectors

Any npm package that exports a `defineConnector(...)` can be loaded next to the built-in connectors:

```bash
ORBITRY_CONNECTORS=orbitry-connector-foo,./my-connectors/bar/src/index.ts npm run dev
```

Each connector is checked against the contract at boot, and a broken one stops the server with a readable message. The dashboard's **Connectors** page lists everything installed, marked built-in or community.

Community connectors run with the server's permissions, so review a package before you add it.

Start one with `npm run connector:new -- <id> "<Name>"`. The guide is [docs/connectors.md](docs/connectors.md).

## Insights and weekly reports

Every hour Orbitry checks each app on its own:

- **Anomalies**: a metric far from its 4-week normal.
- **Creative fatigue**: click-through rate falling on a campaign that is still spending.
- **Stale data**: a source that stopped syncing.

Findings show on the Insights page and on Home, and the warnings go to your Slack webhook. Every Monday it writes last week's growth report and posts it to Slack; an AI summary is optional. Agents can read both with the `get_insights` and `get_weekly_report` MCP tools.

## Goals and pacing

Set monthly targets (revenue, installs, trials, subscriptions, ROAS) and limits (ad spend budget, CPI cap) for an app or the whole workspace. Orbitry projects where the month will land at the last 7 days' pace. It shows what each remaining day needs, and warns on the Insights page and in Slack when a goal is at risk. Agents use `get_goals` and `set_goal`.

## Agent playbooks

[`playbooks/`](playbooks/README.md) holds ready-made agent workflows written as standard `SKILL.md` skills:

- `weekly-growth-report`
- `new-country-launch`
- `creative-fatigue`
- `review-triage`

The MCP server also serves them as **prompts**, so in Claude you can type `/weekly-growth-report`. Their writes are requests like any other, so guardrails and approvals still apply.

## Development

```bash
npm test             # vitest: unit + API + MCP tests on in-memory PGlite
npm run typecheck
npm run db:generate  # after changing packages/db/src/schema.ts
```

## License

Core: [AGPL-3.0](LICENSE). `@orbitry/connector-sdk` and the connector packages: MIT, so you can build and ship connectors freely.
