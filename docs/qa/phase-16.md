# Phase 16 QA: something people can sign up for and pay for

Goal: Orbitry can run as a hosted service at app.orbitry.co. People find it from a landing page, sign up
(email or Google), use a Free plan, and upgrade with Stripe. Ideas from Peekly's dashboard: a market moves
feed, plan-aware blurring, and a sidebar footer with What's new, Request a feature and Connect AI.

| Change | What it does |
| --- | --- |
| Hosted mode | `ORBITRY_CLOUD=true` opens sign-up, turns on plans and limits, and serves the landing page. Self-hosted stays as before: every feature, no limits. |
| Plans | Free ($0: 1 app, 3 sources, 1 person, 2 competitors, the latest 5 market moves), Pro ($29/mo or $288/yr: 3 apps, every source, 3 people, 10 competitors), Studio ($79/mo or $792/yr: unlimited apps and competitors, 10 people). Defined in `packages/core/src/plans.ts`. |
| Limits | Adding an app, a data source, a competitor or an invite over the limit returns `402 plan_limit` with the limit and the plan to move to. The dashboard turns that into an upgrade dialog. |
| Billing | Settings > Plan and billing: usage bars, month/year toggle, plan cards, Stripe Checkout and the Stripe customer portal. Webhook at `/billing/stripe` (signature checked, 5-minute tolerance) keeps the plan, status, interval and renewal date in sync. A cancelled or unpaid subscription falls back to Free. |
| Google sign-in | `/auth/google` with a state cookie. Needs a verified Google email. Links to an existing account with the same email; creates an account and workspace only when sign-up is open. |
| Password reset | "Forgot your password?" emails a one-time link valid for 60 minutes. Using it signs out every device. The answer is the same whether or not the email exists. |
| Email | Resend, with a branded template. Invites are emailed too. Without a key, emails go to the server log. |
| Market moves | Home card. Competitors' new ads (grouped per day), version, price, name and screenshot changes, rating spikes (new: at least 100 or 2% more ratings in a day), keyword climbs and drops of 10 places and top-10 entries. On Free, moves past the latest 5 are blurred. API: `GET /v1/moves`. |
| Product pages | `/site` (landing), `/pricing` (cards and a comparison table), `/privacy`, `/terms`, `/changelog`. Signed-out visitors to `/` go to `/site` in hosted mode. |
| Sidebar | What's new with an unread count, Request a feature (GitHub issues), Connect AI with a New pill, an upgrade card on Free, and "Free plan" under the user name. |

## Bugs found and fixed

- **The upgrade dialog did not open during onboarding,** where a new workspace adds its first apps. The dialog is now mounted on the welcome page too.
- **The upgrade dialog was see-through** over busy pages. It now has a solid background.
- **Yearly prices did not divide by 12** ($290 showed as $24.17/mo). Yearly prices are now $288 and $792 ($24 and $66 a month), shown as "Save 17%".
- **Plan feature lists contradicted the comparison table,** and **the legal text promised self-service account deletion,** which does not exist. Both fixed: closing an account is by email request.

## Checks

| Check | Result |
| --- | --- |
| `npx vitest run` | 42 files, 198 passed, 1 skipped |
| New tests (`tests/phase16-saas.test.ts`) | Plans in self-hosted and hosted mode, Stripe signature, checkout and the full webhook lifecycle, owner-only purchase, password reset, invite email, Google create, find, link and unverified email, closed sign-up, `rankMoves`, the moves feed with blurring |
| `npm run typecheck`, web `tsc --noEmit` | Clean |
| `npm run build:web` | Passed |
| Browser, hosted mode | Sidebar extras and upgrade card; adding a third app on Free opens the upgrade dialog; billing page with usage over the limit; landing, pricing, forgot-password; Market moves empty state |

## Not verified

- **No live Stripe, Google or Resend calls.** They were tested against the documented formats with fakes. Test each with real keys (Stripe in test mode first) before taking payments.
- **The legal pages need a review** by you or a lawyer, with the company's legal name and address added. They are a starting point, not legal advice.
- Stripe Tax, invoices in other currencies, and coupons are not set up.
