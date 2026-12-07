# ◎ Orbitry

**The open-source growth OS for mobile apps. Agent-ready.**

Orbitry puts your whole app lifecycle in one place (store metrics, subscription revenue, ad spend, campaigns and short-form video) and exposes it to AI agents through MCP and scoped API keys. Self-host it with your own platform credentials, or use the hosted version (coming later).

> Status: **early (Phase 1)**. Auth, workspaces, apps, encrypted connections, eight connectors (stores, ad networks, RevenueCat, AppsFlyer), unified daily metrics with ROAS/CAC, campaign performance, an audit log, scoped API keys and an MCP server. Campaign writes with approval gates and content publishing come next. See the [roadmap](docs/PLAN.md#8-yol-haritası).

## Why

A small app team juggles App Store Connect, Play Console, RevenueCat, an MMP, Meta, Google and Apple Ads, TikTok and a social scheduler. Nobody sees *spend → install → trial → paid* on one screen, and agents can only reach one piece at a time. Orbitry normalizes everything into one metrics model and lets your agent read it, and later act on it with approval gates and budget caps.

## Quick start (local, no Docker)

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

Keys can also be limited to specific apps. Every write is recorded in the audit log.

For a local stdio server that reads the database directly: `ORBITRY_API_KEY=orb_... ORBITRY_SECRET_KEY=... npm run mcp:stdio`.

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
GET  /v1/audit-log
POST /webhooks/:connectionId      (inbound, authenticated by the connector)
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
| **Meta Ads** | spend, impressions, clicks, `ad_installs` per campaign and country; campaign status and budgets | Token with `ads_read` (System User) + ad account id. No App Review for your own account |
| **Google Ads** | cost, impressions, clicks, `ad_installs` (DOWNLOAD conversions) per campaign; status and budgets | OAuth client id/secret + refresh token (adwords scope), customer id, optional manager id. No developer token since Sep 2026 |
| **Apple Ads** *(beta)* | spend, impressions, taps, `ad_installs` per campaign (iOS); status and budgets | Apple Ads API client id, team id, key id, EC private key; ad account id. Uses the Platform API v1 (v5 sunsets 26 Jan 2027) |
| **TikTok Ads** | spend, impressions, clicks, `ad_installs` per campaign; status and budgets | Business API access token + advertiser id |
| **AppsFlyer** | `attributed_installs` per media source and campaign | API token V2 (Pull API enabled) + app id |

**Three install numbers, never added together:** `installs` come from the stores and are the total; `ad_installs` are what each ad network claims for its own campaigns; `attributed_installs` are the MMP's view per media source. Store totals and network claims usually disagree, which is the point of seeing them side by side.

Money is stored in USD. Ad accounts billed in another currency need `fxRateToUsd` in the connection config (Orbitry refuses to guess a rate). Ad networks re-pull the last 7 days on every sync because they keep attributing installs; first syncs backfill 30 days. Report-file sources (App Store, Play, AppsFlyer) sync a few times a day at most.

Verified only against recorded/fake API responses so far: Apple Ads (beta), TikTok's install metric name (configurable via `installMetric`), and Google Play column names. Please open an issue with a redacted sample if numbers look off.

## Writing a connector

See [docs/connectors.md](docs/connectors.md). A connector declares its credentials schema (zod), and implements `sync()` (pull), `handleWebhook()` (push), or both. Everything returns canonical `MetricPoint`s.

## Development

```bash
npm test             # vitest: unit + API + MCP tests on in-memory PGlite
npm run typecheck
npm run db:generate  # after changing packages/db/src/schema.ts
```

## License

Core: [AGPL-3.0](LICENSE). `@orbitry/connector-sdk` and the connector packages: MIT, so you can build and ship connectors freely.
