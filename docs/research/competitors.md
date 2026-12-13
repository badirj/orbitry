# Competitor and open-source research

December 2026. What similar products do, how they explain themselves, and what Orbitry takes from them. Feature claims come from each product's own site, docs or README unless noted.

## Who we compared

| Product | What it is | Open source |
|---|---|---|
| Buffer | Social scheduling with analytics. Rebuilt its analytics in 2026 as "Insights". | No |
| Postiz | Social scheduler for 30+ networks, with AI, a public API, webhooks, a CLI and an MCP server. | Yes, AGPL-3.0 |
| Mixpost | Self-hosted social scheduler on Laravel. Free "Lite" for personal use, paid Pro for business. | Partly |
| Postproxy | One API to post to 11+ networks, plus comments, DMs and reviews. Billed per profile; every plan has every feature. | No |
| Pipeboard | MCP servers that let AI assistants read and change Meta and Google Ads. New campaigns start paused, and writes need confirmation. | Partly (Meta Ads MCP) |
| RevenueCat | Subscription backend. Its Overview cards (MRR, trials, revenue, customers) each open a full chart. | SDKs only |
| Appfigures | Downloads, revenue, reviews, keyword ranks and competitor tracking for apps. | No |
| AppFollow | Review management: topic tags, auto-tagging rules, reply templates and AI replies. | No |
| Peekly | App market tracking: competitor moves, ads and rankings in one dashboard. | No |

## What the best ones do to be understood

1. **Plain-words takeaways over raw numbers.** Buffer's Insights turns charts into short sentences ("takeaways") and ranks posts by engagement rate. RevenueCat keeps a few headline cards on top and puts the detail one click away.
2. **Say what the page is for, once.** Good dashboards open with one sentence and the data source, not a wall of controls.
3. **Empty states that teach.** An empty page should say what will appear, where it comes from and the single next step. Zeros on cards teach nothing.
4. **Topics, not just stars, for reviews.** AppFollow groups reviews by theme (bugs, pricing, login) so support can answer one kind at a time, and pairs each theme with a reply template.
5. **Safe writes for AI agents.** Pipeboard starts new campaigns paused and confirms every write. Postiz ships an MCP server and a CLI. Orbitry already has guardrails and approvals for this.
6. **Feature-complete plans.** Postproxy and Postiz sell on limits (profiles, posts, seats), not locked features. Orbitry's plans are built the same way.

## Where Orbitry already stands out

- One place for ads, store data, revenue, reviews, competitors' ads, keyword ranks and posting. The others each cover one or two of these.
- AI agents can act, but every spend or publish change goes through guardrails and approvals.
- Open source and self-hostable with no locked features.

## What this phase took from them

| Idea | Taken from | Where in Orbitry |
|---|---|---|
| "The short version" sentences on more pages | Buffer takeaways | Home, Performance, Reviews |
| Best weekday to post, from your own posts | Buffer best time to post | Performance |
| Review topic tags and a reply to start from | AppFollow | Reviews |
| Rating trend against the period before | Appfigures, AppFollow | Reviews |
| One-line purpose, data-source logos, "How this works" | RevenueCat, Buffer | Every main page |
| Empty states with the next step | General practice | Performance, Reviews |

## Ideas for later

- **AI takeaways and reply drafts.** Buffer and AppFollow both use AI here. Orbitry's keyword topics and templates work without it; AI replies can come in the AI phase, behind approvals.
- **Auto-reply rules for reviews** (AppFollow): for example, thank every 5-star review automatically. Needs an approval and guardrail story first.
- **Best hour to post**, not only the weekday, once there are enough posts per account.
- **Report exports and a weekly email** (Buffer, Appfigures). The Monday report exists in Insights; an email copy would help.
- **More publishing networks** (Postiz, Postproxy reach X, LinkedIn, Threads, Bluesky and more). Orbitry reaches them today through the Postiz connector.

## Sources

- Buffer: [Insights launch](https://buffer.com/resources/meet-insights/), [changelog](https://buffer.com/changelog/insights-a-new-way-to-understand-your-social-performance), [best time to post](https://buffer.com/resources/smart-scheduling/)
- Postiz: [GitHub](https://github.com/gitroomhq/postiz-app), [docs](https://docs.postiz.com/introduction)
- Mixpost: [GitHub](https://github.com/inovector/mixpost)
- Postproxy: [pricing](https://postproxy.dev/pricing/)
- Pipeboard: [site](https://pipeboard.co/), [Meta Ads MCP](https://github.com/pipeboard-co/meta-ads-mcp)
- RevenueCat: [Overview](https://www.revenuecat.com/docs/dashboard-and-metrics/overview), [Charts](https://www.revenuecat.com/docs/dashboard-and-metrics/charts)
- Appfigures: [pricing and features](https://www.appfigures.com/pricing)
- AppFollow: [review management](https://appfollow.io/features/review-management), [auto-tags and semantic analysis](https://appfollow.io/reviews-management-academy/automation-of-collecting-insights-through-reviews-semantic-analysis-and-auto-tagging)
