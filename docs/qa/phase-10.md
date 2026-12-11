# Phase 10 QA: insights and weekly reports

Goal: Orbitry should notice things before you ask. Every hour it checks the numbers on its own, and every Monday it writes a growth report.

| Feature | What it does |
| --- | --- |
| Anomalies | For each app, yesterday's revenue, installs, trials, ad spend and active users are compared with the 28 days before. A finding needs both \|z\| ≥ 2.5 and a move of at least 25%, and series too small to matter are skipped. A drop is marked bad, a rise good, and a spend spike is a warning. |
| Creative fatigue | For each active campaign, click-through rate over the last 3 days is compared with days −13 to −7. A drop of 25% or more fires the rule, provided there are enough impressions; a drop of 40% or more is marked bad. |
| Data health | A connection that has not synced for 26 hours, or that reports an error, is flagged. Brand-new connections get a day of grace. |
| Deduplication | One finding per app, metric and day (and per campaign per week). Running detection again stores nothing twice. |
| Slack | New warn and bad findings go to the workspace webhook. |
| Weekly report | Covers Monday to Sunday against the week before: revenue, spend, installs, trials, ROAS, per-app numbers, the top 5 campaigns by spend with CPI, reviews, published posts and findings. The worker writes it on the first tick of the week and sends it to Slack, once. "This week so far" builds a week-to-date version. |
| AI summary | Optional and on request only, because it calls the paid API: a headline, summary, wins, risks and next steps, with the report data fenced as data. |
| UI | The **Insights** page has a feed (filters, sparkline of the 4 weeks, dismiss, "Check now") and a Weekly reports tab. The sidebar shows an unread count, and Home has an "Orbitry noticed" card. |
| API / MCP | `GET /v1/insights`, `POST /v1/insights/run`, `POST /v1/insights/seen`, `PATCH /v1/insights/:id`, `GET/POST /v1/reports`, `GET /v1/reports/:id`, `POST /v1/reports/:id/narrative`. MCP tools: `get_insights`, `get_weekly_report`. |

## Checks

| Check | Result |
| --- | --- |
| `npm run typecheck` | pass |
| `npx vitest run` | 156 passed, 1 skipped (8 new in `tests/insights.test.ts`) |
| `npm run build:web` | pass |
| Browser: Insights feed, "Check now" on sandbox data | "Nothing unusual" (the sandbox series is smooth, as expected) |
| Browser: Weekly reports, "Build last week" | Nov 30 – Dec 6: totals with week-over-week change, ROAS 1.57× (was 1.66×), per-app rows, top 3 campaigns with CPI |

## Found and fixed during QA

- The report view crashed on a report the worker had built from an earlier data shape (ROAS sat inside the totals). The view now reads both shapes.

## Not checked

- The AI summary against the live API (no key, and it is a paid call). The narrative path is covered by a test with a fake provider.
- Slack delivery to a real webhook.
