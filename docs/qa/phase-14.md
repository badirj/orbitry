# Phase 14 QA: a product, not a demo

Goal: a new user with a real app should always see what works, what is missing, and the next step, on every screen. Missing account basics are filled in too.

| Change | What it does |
| --- | --- |
| Metrics grouped by source | The app page groups numbers by where they come from: Revenue and subscriptions, Downloads, Paid acquisition, Engagement and Attribution. Each card has its trend and a daily sparkline. A group with no data shows a blurred preview, says what it would show, and offers its sources (PostHog, Amplitude and GA4 for engagement; Meta, Google, TikTok and Apple for ads; AppsFlyer and Adjust for attribution). The old flat grid of 13 dashes is gone. |
| Connect without a reload | Clicking a source on a locked group opens its connection form and guide in place. |
| "Waiting for the first sync" | A group whose source is connected but not yet synced says so, with a spinner, instead of looking empty. |
| Getting-started checklist | Home shows "Get Orbitry set up": an animated progress ring and 9 steps (app, store, RevenueCat, ads and analytics, goal, keywords or competitors, Slack, AI agent, team). The next step is highlighted and every step links to the place it is done. Progress comes from `GET /v1/setup`. The list can be hidden and disappears when everything is done. |
| Account settings | `/settings/account`, opened from the user card in the sidebar: name, password change (signs out other devices), "sign out other sessions", workspace name (owners and admins). API: `PATCH /v1/me`, `POST /v1/me/password`, `POST /v1/me/sign-out-others`, `PATCH /v1/workspace`. API keys are refused. |
| App settings | Rename an app, or delete it by typing its name back. Connections, metrics, campaigns, reviews, goals and keywords go with it. |
| Sync status | Connection cards show a status dot with "Synced 3 min ago", "Waiting for first sync", "Syncing" (pulsing) or "Needs attention" with the error and what to do. |
| 404 and error pages | Branded pages with the drifting Orbitry mark and a way back, instead of the framework defaults. |
| Database lock | The embedded database (PGlite) now refuses a second process with a clear message. See the bug below. |

## Bugs found and fixed

- **Two API processes corrupted the embedded database.** A second dev server lost the port race, but by then it had already opened the same PGlite folder and run migrations. After that the database would not start ("could not locate a valid checkpoint record"). Fix: a pid lock file next to the data folder. A second process now stops with "in use by process N", and a stale lock from a dead process is taken over. The broken local folder was moved to `apps/api/.data/pglite-broken-2026-12-12`, not deleted. Production uses real Postgres and is not affected.
- **"Go to dashboard" after onboarding sent you back to onboarding.** The shell redirected to /welcome using an app list cached from before the app was added. It now confirms with the server before redirecting.

## Checks

| Check | Result |
| --- | --- |
| `npm run typecheck` | pass |
| `npx vitest run` | 171 passed, 1 skipped; `tests/account.test.ts` is new (6 tests: profile, password change revokes other sessions, sign-out-others, API keys refused, setup steps, database lock) |
| `npm run build:web` | pass |
| Browser, fresh workspace | demo sign-in, then App Store search "Streaks habit", pick Streaks, recommended sources, then the dashboard; the checklist showed 1/9 |
| Browser, app with no sources | five locked groups with their sources; clicking PostHog opened its form without a reload |
| Browser, sandbox app | live groups with sparklines; status shows "Synced just now" |
| Browser, account and endpoints | rename user and workspace, demo password change refused, empty name rejected |
| Browser, 404, app settings, mobile (375px) | checked |
