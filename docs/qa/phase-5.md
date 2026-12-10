# Phase 5 QA

Goal: close the gaps found in competitor research.

| Competitor | Their strength | Answer in Orbitry |
| --- | --- | --- |
| Buffer | Calendar with posting slots and drag into slots; Home with streaks and weekly metrics | Posting slots in the workspace timezone; queue; drag and drop calendar; Home with KPIs, trends, streak, up next and waiting on you |
| Postproxy | One API, explicit states, retries, idempotency, sandbox mode | `Idempotency-Key` on every write; `sandbox` connector for fake publishing with simulated failures |
| Pipeboard | Agents manage ads with write confirmation | Already covered by guardrails and approvals. New MCP tools `get_calendar` and `queue_post` |

Plus a redesigned dashboard:
- dark aurora theme, sidebar navigation and ⌘K command palette;
- animated KPIs and self-drawing sparklines;
- page transitions, toasts and a staggered layout, built with `motion`;
- `prefers-reduced-motion` respected.

## Checks

| Check | Result |
| --- | --- |
| `npm run typecheck` | pass |
| `npx vitest run` | pass (118, 1 opt-in skipped) |
| `npm run build:web` | pass |
| Browser, at 800 px and 1440 px | pass. Login, one-click sandbox demo, Home KPIs counting up, calendar with timezone-correct slots (UTC+3 browser, UTC slots), dragging a draft onto a free slot, ⌘K search to the app page |

## Findings (fixed)

1. **Editing a post wiped its caption.** `postPatch` came from `postInput.partial()`, which keeps `caption`'s `.default('')`. Any patch without a caption therefore set it to empty. Moving a draft on the calendar exposed it.
   - Fix: the patch schema has no default.
   - Covered by a regression test.
2. **HTML5 drag and drop failed for touch and automation.** Synthetic mouse drags did not fire `dragstart`, and touch devices never do.
   - Fix: replaced with pointer-event dragging and an animated ghost card.
3. **Text got selected while dragging.** Fixed by disabling text selection for the duration of a drag.
4. **The command palette did not focus its input.** The focus call ran before the animated mount. Fixed with `autoFocus`.
5. **Moving a queued draft left its pending publish request at the old time.** The request now follows the post (tested).

## Known limits

- Calendar times show in the browser's timezone. Slots are defined in the workspace timezone, and the editor suggests the browser's.
- The Home streak counts weeks with at least one published post, in UTC weeks.
- Sandbox campaign state (paused, budgets) lives in process memory and resets on restart. Metrics are deterministic.
- Idempotency covers `/v1` writes, not `/mcp`. MCP clients retry tool calls themselves, and every write there is an action request, which you can inspect before retrying.
