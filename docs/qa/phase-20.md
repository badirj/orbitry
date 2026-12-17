# Phase 20: browser QA pass

Every page was opened in the built-in browser, in light and dark, at 1280×800 and on a phone (375 wide), signed out, as a brand-new account and as the demo account. Each page was checked for sideways scroll, clipped text, nameless buttons and broken images, and the main flows were run end to end.

## Flows tested

| Flow | Result |
| --- | --- |
| Landing, pricing, privacy, terms: every internal link | All 200. `#moves` and `#features` anchors exist. |
| Sign-up: empty form | Browser validation stops it. |
| Sign-up with a local test account | Lands on Welcome. |
| Welcome: App Store search, pick an app | Works and moves to the sources step. |
| Wrong password | "Wrong email or password". |
| Demo sign-in button | Lands on Home. |
| Connect Sandbox from an app page | Works; now confirmed with a toast (was silent). |
| Connect YouTube from Connectors | Opens the YouTube form on the app page (was impossible, see below). |
| Goal: empty target | Save stays disabled. |
| Goal: 5,000 revenue | Saved, shown as reached. |
| Goal: delete | Now asks first. |
| App Store keyword | Added (#18), removed after a confirmation. |
| Search palette | Pages, apps, sources, settings, theme. |
| Theme switch from the palette | Works; the choice is kept across pages. |
| `/settings` | Redirects to Account (was a 404). |

## Bugs found and fixed

| Where | Problem | Fix |
| --- | --- | --- |
| App page, Connectors, Content, Competitors | Workspace sources (YouTube, Instagram, TikTok posting, Postiz, Meta and TikTok Ad Library) could not be connected anywhere: the app page listed only per-app sources, while the pages said to connect them there. | The app page offers every source. Workspace sources are saved without an app and marked "shared by all apps". |
| Connectors | Cards had no way to connect, only "Setup docs". | A Connect button opens the form on the current app (or the first app, or Welcome when there is none). |
| Insights | "has not synced for over a day" was added again every day for the same source (7 cards for 3 sources). | One card per source and state. Old cards close when the source syncs again or gets a newer card. Test added. |
| App page | Connecting a source gave no feedback and left the form filled in. | Toast, the form closes, the page scrolls to the connection. |
| App page | Connections could not be removed. | Remove button, with a confirmation that says what goes with it. |
| Goals, App Store, links, invites | Deleted at one click, no undo. | Ask first, like rules, posts and competitors already did. |
| Content, Competitors | Hosted customers were told to set `ANTHROPIC_API_KEY` on the server. | Shown only on self-hosted servers. |
| Inbox | The empty-state icon sat on the heading. "Every hour" in the steps vs "15 minutes" below. | Uses the shared empty style. Comments are fetched every 15 minutes, so the steps say that. |
| Rules | Action values showed raw ("pause"). Budget % showed for every action. Conditions read ">". | Plain labels. Budget % only for "Change its budget". "above / below". |
| Sidebar | A user without a name showed "Signed in". "1 of 1 apps". Over-limit text was cut off. | Shows the email name. Singular and plural. "Over the app limit". |
| Search palette | No sources, settings or theme. | Added; sources appear once you type. |
| Pricing, sign-up | "Start with Pro" lost the plan. The sign-up tab title said "Sign in". | The plan is carried to sign-up and Welcome's last step opens Plan and billing. The title follows the mode. |
| Landing | The Claude logo had no name next to it. | Labelled chip, like Cursor. |
| `/settings` | 404. | Redirects to Account. |

## Not fixed

- AppLovin, AppsFlyer, Adjust, Adapty, Hardal and Amplitude still show letter tiles. They are not in simple-icons, so their logos have to come from each brand's press kit.
- Clicking a source in the Welcome wizard leaves the wizard for the app page. Its last step is only reached with Continue.
- The Imge MCP server did not connect (timed out), so this pass used the built-in browser.

## Checks

- `npm run typecheck`: clean.
- `vitest`: 44 files, 204 passed, 1 skipped.
- `build:web`: clean.
