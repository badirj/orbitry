# Phase 8 QA

Goal: App Store optimization, which AppTweak and Sensor Tower sell. Also a one-click demo sign-in for local testing.

| Gap | Rivals | Orbitry now |
| --- | --- | --- |
| Keyword rank tracking | AppTweak, Sensor Tower, MobileAction | Ranks in the top 200 per storefront: checked when added, then daily. Each keyword shows the 7-day move, a 30-day trend, a 0–100 difficulty score, the top 3 apps, and where tracked competitors rank, flagged when they are above you. |
| Store listing monitoring | AppTweak Timeline | Daily US listing snapshots of your apps and competitors. A change feed records versions with release notes, ratings, price, name and screenshots. Listings are compared side by side, including new ratings per week. |
| Keyword research | AppTweak keyword suggestions | AI keyword ideas from your listing and competitors. Already tracked terms and duplicates are dropped. |
| Agents | — | `get_keyword_ranks`, `get_store_changes`, `suggest_keywords` and `track_keywords`. |
| Local testing | — | A **Try the demo account** button signs in to a shared demo workspace. It is development only and forced off in production. |

## Checks

| Check | Result |
| --- | --- |
| `npm run typecheck` | pass |
| `npx vitest run` | pass |
| `npm run build:web` | pass |
| Browser, 1024 px and 375 px | Demo sign-in, sandbox data. On the App Store page: linked the app through a live App Store search, tracked 4 keywords with live ranks (#1–#3) and difficulty, refreshed, saw the listing card. Mobile has no horizontal overflow. |

## Security

- The demo account's password is random and never shown, so it can only be entered through the button. The endpoint returns 404 when the feature is off. It is off by default in tests, forced off under `NODE_ENV=production`, and can be switched off with `ORBITRY_DEMO_LOGIN=false` (tested).
- Release notes and listing text come from other companies. The MCP descriptions mark them as data, and the keyword prompt fences listing text in tags.
- App Store requests go through the connector fetch, which blocks private hosts.

## Findings (fixed)

1. **The 30-day trend drew a cliff.** Days with no check were sent as `null`, which in JSON looks the same as "unranked". The API now sends only checked days.
2. **The keyword table overflowed at 1024 px.** The columns are now fluid, and the top-3 column hides below 1280 px and on phones.
3. **The listings section stayed empty after the first keywords.** Adding keywords now takes the day's listing snapshot if none exists.
4. **The API crashed on restart with EADDRINUSE**, which is why sign-in failed. The servers were restarted.

## Not verified

- The daily worker run across a real day boundary. It is covered by tests that age the stored dates.
- The AI keyword ideas against the live Claude API; no key on this machine. They are tested with a fake provider.
