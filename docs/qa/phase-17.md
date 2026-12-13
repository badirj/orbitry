# Phase 17 QA: launch check and a clearer Home

Goal: go through everything once more before launch, close what can be closed in code, and make Home
readable for someone who does not live in dashboards.

| Change | What it does |
| --- | --- |
| Email confirmation | Sign-up sends a welcome email with a one-time link (48 hours). Until it is used, the dashboard shows a banner with "Send it again". A password reset or Google sign-in also proves the email. Accounts that existed before count as confirmed. |
| Account takeover fix | Before: anyone could sign up with someone else's email, and when the real owner later used "Continue with Google", Google was linked to that account and the squatter kept their password and session. Now, when Google links an account whose email was never confirmed, the old password and every session are cancelled. |
| Home: "The short version" | The period in plain sentences: revenue and its change, ad spend and what each $1 returned, installs and trials, the app that earned most. A warning when ad spend grows much faster than revenue, linking to Performance. |
| Home: KPI cards | An "i" on each card says what the number means (ROAS explained in words), a one-line hint under the value, the change as a coloured pill with the dates it is compared with, and the value of any day when you move over the chart. Active users says which day it is from. |
| Home: period | 7, 14, 30 or 90 days, remembered per browser. `GET /v1/home?days=` (7 to 90). |
| Home: setup list | Once numbers are flowing, the 9-step list shrinks to the next step, so the numbers come first. |
| Number format | Every number and date in the dashboard uses one format (1,234 and Dec 12). Before, a Turkish browser showed "$4.421", which reads as four dollars. |
| Search and sharing | Page titles per page, `robots.txt` (only the public pages are indexed), `sitemap.xml`, and a link preview image for the landing page. |

## Checks

| Check | Result |
| --- | --- |
| `npx vitest run` | 43 files, 202 passed, 1 skipped |
| New tests (`tests/phase17-launch.test.ts`) | Welcome link confirms once; resend; a reset confirms; Google takes back an unconfirmed account (old session and password rejected); a confirmed account keeps its password when Google is linked |
| `npm run typecheck`, web `tsc --noEmit`, `npm run build:web` | Clean |
| Browser | Home at 1440 px and on a phone: summary, info tips, hover values, 30-day switch, compact setup list. `robots.txt`, `sitemap.xml` and the preview image served. |

## Still open before launch (needs you, not code)

- Domain, Railway, Stripe (products, prices, webhook, portal), Google OAuth client, Resend domain: see `docs/deploy-railway.md`.
- Legal review of the privacy policy and terms, with the company's legal name and address.
- Live test of each connector with a real account; Stripe, Google and Resend have only been tested with fakes.
- Google's OAuth consent screen review (needs the privacy policy URL on the live domain).
- Error tracking (for example Sentry) and database backups on Railway are not set up.
