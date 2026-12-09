# QA: Phase 1 (read: stores, ads, revenue, MMP + MCP)

Date: 2026-12-09. Scope: everything up to commit `fae72b6` plus the fixes below.

## How it was checked

| Check | Result |
|---|---|
| Unit + integration suite (`npm test`, in-memory PGlite) | 52 tests pass |
| `npm run typecheck`, `npm run build:web` | pass |
| Official MCP SDK client over a real HTTP server (`tests/qa-phase1.test.ts`) | connects, lists scope-filtered tools, calls `get_app_overview` |
| Browser smoke test (dashboard via Next proxy) | sign-in, team page, invite link, connection forms |
| CSRF guard over real HTTP (`curl` without client header) | 403 |
| Docker compose | **not run**: no Docker on the QA machine |
| Live platform accounts | **not run**: no credentials. All connectors are verified against recorded/fake responses only |

## Findings and fixes

| # | Severity | Finding | Fix |
|---|---|---|---|
| 1 | High | Cookie-authenticated writes relied on SameSite=Lax alone against CSRF | Writes with a session cookie now require the `x-orbitry-client` header (forces a CORS preflight cross-site). API-key requests unaffected |
| 2 | High | No limit on login attempts | 10 attempts / 15 min per IP and per email → 429 |
| 3 | Medium | No request body limit (webhooks are public) | 1 MB limit → 413 |
| 4 | Medium | No security headers | `secureHeaders` on the API; `X-Frame-Options: DENY`, `nosniff`, referrer policy on the dashboard; `X-Powered-By` removed |
| 5 | Medium | Expired platform tokens (Meta, Google) could only be fixed by deleting the connection and losing its history link | `PATCH /v1/connections/:id`: rotate credentials (merged, re-validated with the platform), change config, rename, pause/resume. Audit log records the rotation without values |
| 6 | Medium | A single user per workspace; roles existed but nobody could be added | Invites (7-day, single-use link), accept page, role change, removal; members are read-only |
| 7 | Low | PEM keys pasted into one-line inputs lost their newlines | Keys are re-wrapped; key/JSON fields are textareas |
| 8 | Low | Same install counted by store, ad network and MMP would add up | Split into `installs`, `ad_installs`, `attributed_installs` (done during Phase 1) |

## Known limitations carried into Phase 2

- FX rates are manual (`fxRateToUsd`).
- Ad-network dates follow the ad account time zone; store and RevenueCat data are UTC.
- Apple Ads (Platform API v1) and the TikTok install metric name are unverified against live accounts.
- In-memory login limiter resets on restart and is per process.
- No password reset flow (needs email delivery).
