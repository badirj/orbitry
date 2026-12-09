# QA: Phase 2 (act: approvals, rules, reviews, publishing)

Date: 2026-12-09. Scope: everything after commit `156bb11`, up to this report.

## How it was checked

| Check | Result |
|---|---|
| Full suite (`npm test`, in-memory PGlite, fake platform APIs) | 84 tests pass |
| `npm run typecheck`, `npm run build:web` | pass |
| `tests/qa-phase2.test.ts` | concurrent approvals, app-restricted keys, settings abuse, MCP write tools over a real HTTP server via the official SDK client |
| End-to-end flows (`tests/actions`, `rules`, `reviews`, `content`) | agent request → guardrails → approval → platform write; rules → queue; review sync → reply; upload → draft → approval → YouTube + Instagram + TikTok, scheduled posts |
| Browser smoke test (fresh instance) | Approvals, Rules (created a rule from the form), Guardrails, Reviews, Content pages |
| Live platform accounts | **not run**: every write is verified against recorded request shapes only |
| Docker | **not run**: no Docker on the QA machine |

## Findings and fixes

| # | Severity | Finding | Fix |
|---|---|---|---|
| 1 | High | "Publish now" ran uploads inside the approving HTTP request. A large YouTube upload or Instagram's processing wait (up to minutes) would hang or time out the request | Publishing runs in the background. Runs are chained per process, never parallel; the request returns `scheduled` |
| 2 | High | Two overlapping runs could both check the same Instagram container and publish it twice | Processing targets are claimed (status flip) before checking and released if still processing |
| 3 | Medium | The notification webhook accepted internal addresses (SSRF to 127.0.0.1, 169.254.169.254, …) | HTTPS only, and literal private, loopback, link-local and CGNAT hosts are rejected. Hostnames that resolve to private IPs are not caught yet (see below) |
| 4 | Medium | Re-validating a stored `content.publish` request at approval time failed on `scheduledAt: null` | Schema accepts null |
| 5 | Low | Publishing connectors failed the catalogue invariant (no sync or webhooks) | Catalogue exposes `supportsPublishing`, `publishMedia`, `campaignActions` and `supportsReviewReplies`; the dashboard uses them |
| 6 | Low | Two regexes lost their backslashes when a script generated them (private-host check, media file extension) | Fixed by hand; covered by tests |

Verified to hold: agents cannot approve their own requests; members cannot approve, reject or change guardrails; hard limits are rechecked on approval; an approved request executes exactly once under concurrent approval; app-restricted keys can neither act on nor list other apps' requests; signed media links reject forged signatures; uploads are type-sniffed (HTML is refused) and size-capped; publish/review writes are audited without secrets.

## Known limitations carried into Phase 3

- Webhook SSRF check is lexical: it does not resolve DNS.
- Uploads are buffered in memory (default cap 256 MB) and stored on local disk. S3-compatible storage is a `Storage` implementation away.
- Background publishing is in-process. With several API replicas, run the scheduler in one place (`ORBITRY_EMBEDDED_WORKER=false` + `npm run worker`).
- Meta budget changes only work on campaign-level (Advantage+) budgets. Google Ads refuses shared budgets on purpose.
- Instagram needs a public `ORBITRY_PUBLIC_URL`. TikTok direct posts need an audited app.
- Full campaign creation (new campaigns, ad sets, creatives) is not here yet; it is planned for Phase 3 together with the creative library.
