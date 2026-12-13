# Phase 18 QA: every page explains itself

Goal: give every page what Home got in Phase 17 (a clear purpose, plain-words numbers, real logos) and learn from
competitors and open-source tools. The research is in `docs/research/competitors.md`.

| Change | What it does |
| --- | --- |
| Page header | Every main page now opens the same way. It shows the title and one sentence on what the page is for. Next to them are the logos of the services the page reads from, and a "How this works" strip with 3 steps. On a computer the strip is open on the first visit; on a phone it starts closed. Once closed, it stays closed. The pages: Performance, Reviews, Competitors, App Store, Insights, Goals, Inbox, Calendar, Content, Apps, Approvals, Rules, Connectors and AI agents. |
| Shared parts | `PageHead`, `ShortVersion` and `EmptyGuide` live in `components/PageGuide.tsx`. Home's summary now uses `ShortVersion`. |
| Performance | The short version gives the total views and engagement, the best post and its share of views, and each platform's share of views. With 6 or more posts it also names the weekday whose posts got clearly more views (borrowed from Buffer's best-time-to-post idea). Each number card has an "i" tip. Post links show platform logos. An empty period shows what will appear and links to Content and Calendar. |
| Reviews | Reviews are tagged by topic from their words: bugs and crashes, price and subscription, ads, login and data, feature requests, praise. You can filter by topic, and each review offers a suggested reply that fits its topic (borrowed from AppFollow). The short version gives the average rating and how it moved against the period before, the share of 1–2 star reviews, the most common topic, and how many reviews have no reply. The empty state links to connecting a store. |
| Reviews API | The `GET /v1/reviews` summary now also returns `unanswered` and `previous { total, averageRating }`. The dashboard compares with the earlier period only when it has at least 5 reviews, because history right after connecting may be incomplete. |
| Logos | AdMob, Unity, Snapchat, Mixpanel, Stripe and Postiz now show their real marks (Simple Icons, CC0). Snapchat's mark is dark on yellow. AppLovin, Adjust, AppsFlyer, Amplitude, Adapty and Hardal are not in Simple Icons, so they keep their monogram. |
| Plain names | Rules use plain metric names, such as "Cost per install" instead of `cpi`. The campaign table shows CPI in dollars and has tips for CPI and CTR. |
| Home warning link | The "ad spend grows faster than revenue" warning used to link to Performance, which is about posts. It now links to the app's campaigns (`/apps/{id}#campaigns`), or to Apps when all apps are shown. |

## Checks

| Check | Result |
| --- | --- |
| `npx vitest run` | 44 files, 203 passed, 1 skipped |
| New test (`tests/phase18-pages.test.ts`) | The reviews summary counts unanswered reviews and compares with the period before, whatever the list filter |
| `npm run typecheck`, web `tsc --noEmit`, `npm run build:web` | Clean |
| Browser, 1440 px | All 14 pages render the new header. Performance and Reviews were checked with sample data injected into the browser, so the short version, topic chips and suggested replies could be seen. The demo workspace has no posts or reviews. |
| Browser, phone | No sideways scroll. The steps start closed and open on tap. |

## Not done

- The demo workspace has no posts or reviews, so on a fresh demo these two pages show their empty states.
- Topics come from keywords, so they work best in English. AI tagging and AI reply drafts are planned for the AI phase.
