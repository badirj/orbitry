# Phase 11 QA: goals and pacing

Goal: say what this month should bring, and hear early when it will not.

| Feature | What it does |
| --- | --- |
| Goals | Monthly targets that repeat every month. Growth targets ("at least"): revenue, installs, trials, subscriptions, ROAS. Limits ("at most"): ad spend budget and a CPI cap. A goal covers one app or the whole workspace, with one goal per app and metric; setting it again changes the target. |
| Forecast | The month-to-date total plus the last 7 days' daily rate for the remaining days. ROAS and CPI project the numerator and denominator separately. |
| Status | **Reached** when a growth target is already met. **On track** when the forecast meets the target. **At risk** within 10% of it. **Off track** otherwise. A budget that is already spent is off track (shown as "Over limit"). |
| Pace | What each remaining day must bring (growth) or may cost (budgets). |
| Alerts | The hourly insight check adds a *goal* insight when a goal becomes at risk or off track, or is reached: once per goal, status and month. Warnings also go to Slack. |
| Weekly report | Has a "Goals this month" section. |
| UI | **Goals** page: summary line, a card per goal (actual against target, a progress bar with the forecast and a "today" marker, a month chart with a dashed projection and the target line, forecast and daily pace), and an inline form to add a goal. Home has a "This month's goals" strip; the Insights feed has a Goals filter. |
| API / MCP | `GET /v1/goals`, `POST /v1/goals` (create or update), `DELETE /v1/goals/:id`. MCP: `get_goals` (metrics:read), `set_goal` (apps:write). |

## Checks

| Check | Result |
| --- | --- |
| `npm run typecheck` | pass |
| `npx vitest run` | 162 passed, 1 skipped (6 new in `tests/goals.test.ts`) |
| `npm run build:web` | pass |
| Browser: add a goal from the form | saved and shown |
| Browser: 5 goals on sandbox data (Dec 11, 21 days left) | Revenue $3,159 / $9,000, forecast $9,867: on track. Ad budget $5,000, forecast $6,289: over limit. Installs 3,808 / 12,000, forecast 11,908: at risk. ROAS 1.55× / 1.50×: on track. CPI cap: on track. |
| Browser: "Check now" | 3 goal insights with the right severity and text; running it again adds none |
| Browser: Home | the goals strip shows status badges and bars |

## Not checked

- Mobile layout of the Goals page.
- Behavior on the first day of a month, beyond the unit tests: there are no complete days yet, so the forecast is the full month at the recent pace and no alert fires.
