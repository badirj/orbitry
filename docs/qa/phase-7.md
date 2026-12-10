# Phase 7 QA

Goal: competitor creative intelligence by app type, ad-level control of your own campaigns (Pipeboard's strong suit), and a dashboard that works on a phone.

| Gap | Rivals | Orbitry now |
| --- | --- | --- |
| Competitor ads | Foreplay, AppGrowing, SocialPeta, MobileAction (paid, closed data) | **Competitors** page built on the official Meta Ad Library and TikTok Commercial Content APIs. Apps of the same type come from the App Store (same category and keywords, most-rated first). The feed is sorted by days running with a 🏆 winner badge at 30+ days, and has filters, a swipe file, launch-cadence sparklines and a twice-daily rescan. |
| Creative strategy | Foreplay briefs, agency work | AI **creative brief**: Claude reads the longest-running ads and returns angles, gaps and five ad ideas. |
| Ad-level control | Pipeboard (Meta ads via MCP) | Per-ad spend, installs, CPI and CTR inside each campaign, with the best and worst CPI flagged. Single ads can be paused or resumed through guardrails (`ad.pause` / `ad.resume`). |
| Mobile | Buffer apps | Drawer navigation (swipe to close), a bottom tab bar with an animated pill, a swipeable calendar, and toasts above the tab bar. |
| Agents | Pipeboard / Postproxy MCP | `list_campaign_ads`, `pause_ad`, `resume_ad`, `list_competitors`, `get_competitor_ads`, `find_competitor_apps`, `track_competitor` and `competitor_creative_brief`. New `intel:read` / `intel:write` scopes. |

## Checks

| Check | Result |
| --- | --- |
| `npm run typecheck` | pass |
| `npx vitest run` | pass (140, 1 opt-in skipped) |
| `npm run build:web` | pass |
| Browser, 1024 px and 375 px | Competitors: live App Store suggestions (real iTunes API), tracked two apps, sandbox ads, winners, swipe file, filters. App page: expanded campaign ads, paused one ad. Mobile: tab bar, drawer, calendar. |

## Security and abuse

- Ad text is written by other companies. The brief prompt fences it in `<ads>` and neutralizes tag look-alikes (tested), and the MCP tool descriptions tell agents to treat it as data.
- Meta's `ad_snapshot_url` and paging links carry the caller's access token. Orbitry never stores or follows them with the token in the URL: the token goes in the header, and the stored link is the public Ad Library page (tested).
- Pausing an ad lowers spend and runs right away. Resuming one adds spend, so an agent's resume waits for approval (tested).
- App-scoped keys only see competitors tied to their apps (tested); `intel:write` is needed to track or scan.
- App Store lookups go through the connector fetch that blocks private hosts.

## Findings (fixed)

1. **The page grew wider than the window.** The layout grid used `1fr`, so the horizontally scrolling competitor strip stretched the page to 1239 px. The column is now `minmax(0, 1fr)`, which also protects every other page.
2. **The filter row overflowed at 1024 px.** It now wraps.
3. **The "All competitors" card showed the current filter's count**, for example 2 in the swipe file. It now shows the total.
4. **The calendar squeezed seven days into 375 px.** Days are now a swipeable row on phones.
5. **The KPI row broke 3+1 at 1024 px.** It now fits four.
6. **The campaign expand button had no accessible name.** It is now labelled "Ads in …".
7. **The upsert counted rows as new by comparing timestamps, which was wrong.** It now uses `xmax = 0`.

## Not verified

- Meta Ad Library and TikTok Commercial Content API were not called live: both need approved identities. Request and response handling follows the official references (Graph API v27.0, TikTok docs Sep 2026) and is tested with recorded shapes. TikTok's docs disagree on `country_code` vs `country_code_list`; the connector sends `country_code`.
- Meta per-ad insights (`level=ad`) were tested with a recorded mapping only.
- The creative brief was not run against the live Claude API; no key on this machine. It is tested with a fake provider.
- The local dev database in `apps/api/.data` would not open ("PGlite failed to initialize"); it was most likely damaged when the Phase 6 servers were stopped. QA ran on a fresh database in a temporary folder. The repo is not affected.
