# Orbitry features and status

What Orbitry does today, what each part needs before it works on a real app, and what has been tested against a live service. Updated in Phase 14 (December 2026).

**Legend**

| Status | Meaning |
| --- | --- |
| **Ready** | Works on a real app with no keys. Uses public store data or Orbitry's own data. |
| **Needs keys** | Works once you connect that service with your own credentials. |
| **Needs a public URL** | The service has to call Orbitry, so Orbitry must be reachable from the internet. That means a deployment, or a tunnel with `ORBITRY_PUBLIC_URL` set. |
| **Needs AI** | Needs `ANTHROPIC_API_KEY` on the server. The assistant is off without it, and everything else keeps working. |

**About testing.** Every connector follows the vendor's official API documentation. Each one has automated tests built from the documented response shapes. Only the public store lookups have also been run against the live services: App Store search and lookup, App Store keyword ranks, and Google Play lookup. The others have not yet been tried with a real account. Expect small fixes the first time each one meets real data; the connector's error message names the field or permission at fault.

## 1. Getting a real app in

1. **Add the app.** Pick the store first: App Store, Google Play or both.
   - App Store: search by name. Orbitry takes the name, icon and App Store id from Apple's public search.
   - Google Play: search by name, or paste the package name (`com.company.app`) or the Play Store link. Orbitry reads the name, icon, developer and rating from the public store page.
   - Both: pick the App Store version, then the Play version (searched with the same name). Either store can also be added later from the chips under the app name on its page.
   - Not published yet: add it by hand with a bundle id or package name.
2. **What works at once, with no keys:** the app's colors and background, App Store ratings and listing changes, keyword ranks, competitor tracking, goals, rules, the AI agent connection, and the content calendar (drafts).
3. **Connect sources.** Home has a getting-started checklist, and the app page groups metrics by source: each empty group names the sources that fill it. Each connection form has step-by-step instructions, a time estimate, what you get, and the app's store ids filled in where the connector needs them. Keys are checked as soon as you save, and encrypted at rest.

### Where each number comes from

| Number | Source to connect | Note |
| --- | --- | --- |
| Downloads (iOS) | App Store Connect | First-time downloads and re-downloads per day and country. Apple's reports run a day behind. |
| Installs and uninstalls (Android) | Google Play | Daily, from Play Console report files. |
| **Revenue, trials, renewals, refunds** | **RevenueCat** | Arrive in real time through the RevenueCat webhook, so they need a public URL. History starts the day the webhook is added. |
| MRR, active subscriptions | RevenueCat | A snapshot on every sync. Needs only the API key, no public URL. |
| Ad spend, impressions, clicks, ad installs | Meta Ads, Google Ads, TikTok Ads, Apple Ads | Per campaign, converted to USD with the rate you set. |
| Attributed installs | AppsFlyer, Adjust, or Orbitry's own SDK and links | |
| Active users, sessions | GA4, PostHog, Amplitude | |

**Do we need RevenueCat to see revenue?** Today, yes. App Store Connect and Google Play bring downloads and reviews but not store proceeds. Importing proceeds from the store reports is a planned addition. Without RevenueCat, Revenue and ROAS stay empty for that app.

## 2. Features

### Overview

| Feature | What it does | Status |
| --- | --- | --- |
| Home | "The short version": the period told in plain sentences (what you made, what ads cost and returned, installs and trials, which app earned most) with a warning when ad spend outgrows revenue. KPI cards explain themselves (an "i" on each, a one-line hint) and show the value of any day on hover. Pick 7, 14, 30 or 90 days. Goals, market moves, insights, upcoming posts, posting streak. Once numbers flow, the setup list shrinks to the next step. | Ready (numbers need sources) |
| Apps and app page | App cards with 30-day numbers and each app's own colors and pattern. The app page has a hero with store links, KPIs, campaigns with ad-level detail, connections and attribution. | Ready |
| Ad revenue | For apps that show ads: AppLovin MAX and AdMob earnings and impressions get their own group on the app page, with ad ARPDAU. ROAS counts ad revenue together with purchase revenue. | Needs keys |
| Custom source | Drop a CSV on the app page or push rows from a script to bring in numbers from any tool. Re-uploading the same file counts it once. | Ready |
| App switcher | Top-left. The choice holds across pages, and each app gets its own background drawn from its icon. | Ready |
| Insights | Checks every hour for metric anomalies (against a 4-week normal), creative fatigue (falling CTR on campaigns still spending), stale or failing sources, and goals at risk or reached. Warnings go to Slack. | Ready (needs data to find anything) |
| Weekly report | Every Monday: last week against the week before, per app, top campaigns, goals, reviews and posts. Posted to Slack. The written summary is optional. | Ready; summary needs AI |
| Goals | Monthly targets (revenue, installs, trials, subscriptions, ROAS) and limits (ad budget, CPI cap), with a month-end forecast and daily pace. | Ready |
| Performance | Results of published posts per network, with plain takeaways: best post, share of views per platform, best weekday. | Needs keys (social connectors) |

### Grow

| Feature | What it does | Status |
| --- | --- | --- |
| Content and calendar | Compose posts with media for several networks, schedule them, drag them around the calendar, and use free-slot suggestions. Publishing goes out at the scheduled time. | Drafts ready; publishing needs keys (Instagram, YouTube, TikTok or Postiz) |
| Writing assistant | Three caption options that learn from your best posts. | Needs AI |
| Video studio | Renders promo, review-quote and feature videos from templates (Remotion) with your app's colors and screenshots. | Ready (renders on the server) |
| Inbox | Comments from Instagram and YouTube, sorted by intent, with drafted replies (replies need AI). Replies go through approvals. | Needs keys |
| Competitors | Track competitor apps from the App Store. Their running ads come from the Meta and TikTok ad libraries; "winner" ads are the ones running longest. Includes a swipe file. | Tracking ready; ads need keys (Meta Ad Library, TikTok Commercial Content API) |
| App Store (ASO) | Keyword rank tracking in any country with difficulty and trend, listing change feed (versions, rating, price, name, screenshots) for your apps and competitors, and keyword ideas (ideas need AI). | Ready (App Store only; Google Play ranks are not tracked) |
| Reviews | Reviews from both stores in one list, with a rating summary and trend, topic tags (crashes, price, ads, login, ideas, praise), suggested replies, filters and replies. Agent replies go through approvals. | Needs keys (App Store Connect, Google Play) |
| Approvals | Every write (budget change, pause, reply, publish) from people, rules or AI agents waits here unless guardrails allow it. Shows a diff for each. | Ready |
| Rules | "If CPI > $3 for 3 days, pause" style automation on campaigns, with cooldowns and a preview. | Ready; acts only on connected ad accounts |

### Platform

| Feature | What it does | Status |
| --- | --- | --- |
| Connectors | 19 sources across stores, revenue, ads, attribution, analytics and social, plus a sandbox with 60 days of demo data. There is a template for adding new ones (`templates/connector`). | See section 3 |
| AI agents (MCP) | Orbitry is an MCP server. Claude Code, Claude Desktop, Cursor and other clients connect with an API key; setup snippets are generated per client. The page shows which clients connected, when, and the last tool used. | Ready (the agent itself runs on your side) |
| API keys | Read or write scopes, optionally limited to some apps. | Ready |
| Team | Invite people as admin or member (members are read-only). The invite link is copied and sent by you; Orbitry does not send email. | Ready |
| Guardrails | Limits for automatic changes: maximum budget change, daily spend cap, which actions need approval. | Ready |
| Attribution | Short links with deep linking, Orbitry's own iOS and Android SDKs (`sdks/`) for installs, and SKAdNetwork postbacks. | Links ready; SDK installs need the SDK in your app; postbacks need a public URL |
| Slack | Insights, goal alerts and weekly reports go to an incoming webhook (Settings). | Ready once the webhook is set |
| Audit log | Every change, with who made it (person, key, rule or agent). | Ready |
| Account | Name, password change (signs out other devices), sign out other sessions, workspace name. | Ready |
| App settings | Rename, or delete with typed confirmation. | Ready |
| Getting started | A 9-step checklist on Home that tracks what is set up. | Ready |
| Demo sign-in | One-click demo account. Development only; off in production. | Development only |
| Market moves | A feed on Home: competitors' new ads, version updates, price, name and screenshot changes, rating spikes, and keyword climbs, drops and top-10 entries. Each row links to the app or competitor. | Ready (needs competitors or keywords) |
| Sign-up and sign-in | Email and password, "Continue with Google", and password reset by email (one-time link, valid 60 minutes). New accounts get a welcome email with a link to confirm the address, and a banner until they do. | Google and email need keys |
| Plans and billing | Free, Pro and Studio with limits on apps, data sources, teammates, competitors and visible market moves. Stripe Checkout to buy, the Stripe portal to change or cancel. Hitting a limit opens an upgrade dialog. Only in hosted mode: self-hosted has no plans or limits. | Needs Stripe keys |
| Emails | Password resets and invites through Resend, in Orbitry's own template. Without a key they go to the server log. | Needs a Resend key |
| Product pages | Landing page, pricing with a plan comparison, privacy policy and terms, changelog. | Ready (legal text needs review) |
| Sidebar extras | What's new (with an unread count), Request a feature, Connect AI, and an upgrade card on the Free plan. | Ready |

## 3. Connectors

| Connector | Gives | What you need | Public URL |
| --- | --- | --- | --- |
| App Store Connect | iOS downloads, re-downloads, reviews and replies | API key (.p8), issuer id, key id, vendor number | No |
| Google Play | Android installs, uninstalls, reviews and replies | Service account JSON invited in Play Console, reports bucket id | No |
| RevenueCat | Revenue, trials, conversions, renewals, refunds (webhook); MRR, active subscriptions (API) | Secret API key v2, project id, webhook secret | **Yes**, for the webhook |
| Apple Ads | Spend, taps, installs; pause and budget changes | API client, team, key id, private key, ad account id | No |
| Meta Ads | Spend, impressions, clicks, installs per campaign and ad; changes | System-user token, ad account id | No |
| Google Ads | Spend, clicks, conversions; changes | Developer token, OAuth client, refresh token, customer id | No |
| TikTok Ads | Spend, impressions, clicks, installs; changes | Access token, advertiser id | No |
| AppsFlyer | Attributed installs | API token V2, app id | No |
| Adjust | Attributed installs | API token, app token | No |
| GA4 | Active and new users, sessions | Service account JSON, property id | No |
| PostHog | Active users, sessions | Personal API key, project id | No |
| Amplitude | Active and new users | API key, secret key | No |
| Instagram | Publish posts and reels, insights, comments | Long-lived token, IG user id | No |
| YouTube | Upload, stats, comments | OAuth client, refresh token | No |
| TikTok (content) | Post videos, stats | Developer app, refresh token (private posts until TikTok audits the app) | No |
| Postiz | Publish through every network in Postiz | API key | No |
| Meta Ad Library | Competitors' Facebook and Instagram ads | Identity-confirmed user token | No |
| TikTok Ad Library | Competitors' TikTok ads (EU) | Approved Commercial Content API client | No |
| AppLovin MAX | Ad revenue and ad impressions per day, platform, country (last 45 days) | Report Key | No |
| AdMob | Ad revenue and ad impressions per day, platform, country | OAuth client, refresh token (admob.readonly), publisher id | No |
| AppLovin Ads | Spend, impressions, clicks, installs per campaign (last 45 days) | Report Key | No |
| Unity Ads | Spend, starts, clicks, installs per campaign, country, platform | Service account key id and secret, organization id | No |
| Snapchat Ads | Spend, impressions, swipes, installs per campaign; campaign status and budget | OAuth app, refresh token, ad account id | No |
| Adapty | Revenue, trials, conversions, renewals, refunds, cancellations, billing issues (webhook) | A shared secret Orbitry generates | **Yes**, for the webhook |
| Stripe | Web payments, refunds and revenue | Restricted key with Balance: Read | No |
| Mixpanel | Active and new users, sessions | Service account, project id, region | No |
| Hardal | Sessions; orders and revenue from the Commerce report | API key, tenant id | No |
| Custom source | Any metric: CSV upload on the app page, or JSON/CSV pushed to a webhook. Covers ironSource, Mintegral, Moloco, Liftoff, Singular, Superwall and spreadsheets until they have their own connector | A token Orbitry generates | Only to push |
| Sandbox | 60 days of realistic demo data for everything above | Nothing | No |

## 4. Running it for real

- **Local:** `npm run dev` (API, worker and MCP on :4000) and `npm run dev:web` (dashboard on :3000). Data lives in an embedded Postgres (PGlite) under `apps/api/.data`.
- **Railway (the hosted setup):** one service from the Dockerfile plus a Postgres database. See [deploy-railway.md](deploy-railway.md).
- **Hosted service:** set `ORBITRY_CLOUD=true` for sign-ups, plans and the product pages, then the Google, Stripe and Resend keys. See [deploy-railway.md](deploy-railway.md).
- **Server:** `docker compose up` runs it with Postgres. Set `ORBITRY_PUBLIC_URL` to the public https address; this also turns on secure cookies. Set `ORBITRY_SECRET_KEY` for encrypting keys, `ANTHROPIC_API_KEY` for the assistant, and a Slack webhook in Settings.
- **Webhooks on a laptop:** run a tunnel (for example `cloudflared tunnel --url http://localhost:4000`) and set `ORBITRY_PUBLIC_URL` to the tunnel address before connecting RevenueCat.

## 5. Not built yet

- Store revenue (proceeds) from App Store Connect and Google Play.
- Google Play keyword ranks and Play listing change tracking.
- Email alerts and the weekly report by email (Slack only today; invites and password resets do send email).
- Closing an account yourself: today it is by email request, as the terms say.
- One-click OAuth connection for Google Ads, Meta and TikTok (signing in to Orbitry with Google works). Today you paste tokens and follow the guide in each form.
- A test run of each connector against a real account (see "About testing" above). The Phase 15 connectors were built from each platform's API documentation and tested against recorded responses only.
- Own connectors for ironSource (LevelPlay), Mintegral, Moloco, Singular and Superwall: their API documentation could not be read to confirm the formats. Use the Custom source for them today.
