# Phase 15 QA: more sources, and a way to host it

Goal: the networks and tools indie studios actually use can feed Orbitry, and anything without its own
connector still can. Orbitry can be hosted on Railway at app.orbitry.co.

| Change | What it does |
| --- | --- |
| 10 new connectors | AppLovin MAX and AdMob (ad revenue), AppLovin Ads, Unity Ads and Snapchat Ads (paid acquisition), Adapty and Stripe (revenue), Mixpanel and Hardal (engagement), and the Custom source. Each has a form, a step-by-step guide and its brand mark. |
| New metrics | `ad_revenue` and `ad_impressions`. The app page has an "Ad revenue" group with ad ARPDAU, and ROAS now counts ad revenue too. |
| Custom source | Any metric from any tool. Drop a CSV (wide: a column per metric, or long: date, metric, value) on the connection card, or push JSON or CSV to the webhook with the token. The same file counts once; a new file for the same days replaces those numbers. API: `POST /v1/connections/:id/import`. |
| Generated secrets | The Custom source token and the Adapty authorization value are made for you in the form, ready to copy. |
| Onboarding | The Sources step shows the new connectors, and an "Anything else" group for the Custom source. |
| Railway | `railway.json` and `scripts/start.mjs` run the dashboard and the API in one service. Webhooks, tracking links, the SDK and MCP are served at the domain root, so `ORBITRY_PUBLIC_URL` is just `https://app.orbitry.co`. Guide: `docs/deploy-railway.md`. |

## Research

- **Hardal** (usehardal.com) is a server-side, cookieless analytics and commerce tracking product with an Analytics API at `api.hardal.ai` (Bearer key, tenant id). Orbitry reads sessions from the overview report and orders and revenue from the commerce breakdown.
- **Built from documentation that could be read and checked:** AppLovin MAX and advertiser reporting, AdMob Network Report, Unity Advertise Stats v2, Snapchat Marketing API, Adapty webhooks, Mixpanel segmentation, Stripe balance transactions, Hardal Analytics API.
- **Not built:** ironSource (LevelPlay), Mintegral, Moloco, Singular and Superwall. Their documentation could not be read to confirm the formats, so these go through the Custom source for now.

## Bugs found and fixed

- **Webhook-only connectors failed the connector contract.** Adapty and the Custom source declared `read:metrics` without a `sync`. They now declare only `webhooks`.
- **CSV uploads would have hit the 1 MB body limit.** Imports now share the upload limit used for media.
- **Apple's SKAdNetwork postback path ends in a slash,** which the dashboard proxy drops. The API now answers both spellings.

## Checks

| Check | Result |
| --- | --- |
| `npm run typecheck` | pass |
| `npx vitest run` | 188 tests: all pass except 1 skipped. New: `tests/phase15-connectors.test.ts` (15 tests: every mapper, request shapes against a fake API, AdMob currency, Snapchat time zones, Adapty webhook auth, verification ping and duplicates, Custom source parsing, webhook push and CSV import through the API) |
| `npm run build:web` | pass |
| `scripts/start.mjs` | the dashboard and the API both started from one command; `/health` and `/login` answered |
| Browser | Streaks app: the new groups list their sources; the "Using ironSource, Moloco…" card opened the Custom source form with a generated token; connected; a CSV drop imported 6 days, and Ad revenue, Downloads, spend and ROAS (0.42×, counting ad revenue) appeared |

## Not verified

- No connector from this phase has run against a live account. Each was built from the platform's documentation and tested against recorded response shapes. Expect small fixes on first contact.
- The AppLovin advertiser report's exact response wrapper was not confirmed; the connector accepts both `{ results: [...] }`, as the MAX report answers, and a bare array.
- The Railway deploy itself has not been run: it needs the Railway account and the domain.
