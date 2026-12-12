# Phase 13 QA: real apps in, real sources connected

Goal: adding your own app and connecting its data should be clear without asking anyone. This phase also adds a feature list that says honestly what works and what each part needs: [docs/FEATURES.md](../FEATURES.md).

| Change | What it does |
| --- | --- |
| Store choice first | Onboarding starts with App Store, Google Play or both. "Both" walks through two searches: first App Store, then Google Play searched by the same name, with "add iOS only" as a way out. |
| Google Play lookup | `GET /v1/intel/play-lookup?q=` takes a package name, a Play Store link, or a name. For a name it reads the public search page, then each result's page; for a package or link it reads that app's page. It returns name, icon, developer, category and rating. No key needed. |
| Adding the other store later | Store chips under the app name on its page link to the listings, and offer "+ App Store" or "+ Google Play" with an inline search. |
| Recommended sources | The second onboarding step puts the sources that fit the platform first (App Store Connect and/or Google Play, plus RevenueCat), each with what it brings. Stores that do not apply are hidden. |
| Connection guides | Every form now has readable field names with the hint under each field, and a "How to connect" panel for 18 connectors: numbered steps, a time estimate, what you get, and caveats. For example, RevenueCat webhooks need a public URL. Store ids Orbitry already knows are filled in: Play package name, Apple ID, AppsFlyer app id. |
| "No data sources yet" | An app with no connections says what already works from public store data, and offers the right sources to connect. |
| Icons that fail to load | Store CDNs sometimes drop requests when many icons load at once. `AppIcon` retries once, then falls back to the monogram. |
| Login | The orbit now has the Orbitry mark in its center. |

## Checks

| Check | Result |
| --- | --- |
| `npm run typecheck` | pass |
| `npx vitest run` | 165 passed, 1 skipped (3 new in `tests/play.test.ts`) |
| `npm run build:web` | pass |
| Live Google Play search, by name and by package | "Duolingo" returned com.duolingo (4.8, 52.7M ratings) and the right related apps |
| Browser: Both stores for Duolingo | App Store pick, then Play pick; the app was created with both ids and the Duolingo icon gave it green waves |
| Browser: recommended sources and the RevenueCat form | guide panel, readable labels and hints shown |
| Browser: Streaks with no connections | the "No data sources yet" card offers App Store Connect and RevenueCat; the chips offer "+ Google Play" |

The Duolingo app made for QA was deleted afterwards.

## Found while writing the feature list

- App Store Connect and Google Play import downloads and reviews but not store revenue. The guides first promised proceeds; they are corrected, and revenue needs RevenueCat. This is listed under "Not built yet".
- No connector except the public store lookups has been run against a live account yet. FEATURES.md says so.
