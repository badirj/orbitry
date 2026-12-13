# Phase 19 QA: a new sidebar

Goal: a sidebar that is clearer and nicer to use. The idea came from a sidebar design the owner shared. Orbitry's version uses its own colours, sections and actions.

| Change | What it does |
| --- | --- |
| Floating panel | The sidebar is a rounded glass panel with a margin around it, instead of a full-height column. |
| Current page joins the rail | The current page is shown in light colour and joins a light rail on the right, with curved corners where they meet, like a tab. It slides to the new page when you navigate. The bottom of the rail names the section you are in (Overview, Grow, Platform). |
| Quick actions on the rail | New post, search, what's new (with a dot when there is something unread), request a feature, and GitHub. These replace the three text links that used to sit under the list. |
| Search in the sidebar | "Search… Ctrl K" opens the command palette. On a computer the top bar is gone, so pages start higher. Phones keep their top bar. |
| Settings tree | Settings opens a tree under it: Account, Team, Plan and billing, API keys, Guardrails. The page you are on gets a lit dot. Plan and billing, and Account, are now in the sidebar; before, they were only reachable from the user card. |
| Counts | Insights, Inbox and Approvals counts are amber pills. |
| Plan card | On the Free plan, a ring shows how close the workspace is to whichever limit it is nearest (apps, sources, seats or competitors), with an "Upgrade to Pro" button. |
| User card | The avatar shows initials and an online dot. "…" opens Account, Plan and billing, and Sign out. |
| Collapse | The arrow at the top shrinks the sidebar to icons only, with a tooltip for each icon. The choice is remembered per browser. |
| Short screens | The list scrolls on its own so the current page is always in view, including when the plan card loads later and makes the list shorter. |
| Phone | The drawer uses the same list, without the rail. |

## Checks

| Check | Result |
| --- | --- |
| Web `tsc --noEmit`, `npm run typecheck`, `npm run build:web` | Clean |
| Browser, 1000 × 760 and 1440 × 900 | Reviews: the current page joins the rail with curved corners. Team: the tree is open with Team lit and the rail reads "Platform". The user menu opens. |
| Browser, collapsed | 86 px wide, icons only, the current page lit, the plan ring and the avatar shown. |
| Browser, phone | No sideways scroll. The drawer shows the full list with search and the plan card. |

## Light and dark themes

The owner asked for the dashboard to start in a light theme built on the same design, and for the dark theme to use dark tones instead of black.

| Change | What it does |
| --- | --- |
| Light by default | Lavender page background, white cards and menus, dark text. The sidebar is a soft lilac panel with a white rail, and the current page joins the rail in white, as in the shared design. |
| Dark theme | Deep plum tones (`#15111f` page, plum-tinted sidebar), not black. |
| Switching | The moon/sun button on the sidebar rail, or "Dark theme" in the account menu. The choice is saved per browser. A small script applies it before the page draws, so dark users never see a flash of light. |
| How it is built | Colours are theme variables. Overlays use `rgba(var(--ink), …)`: white on dark, deep violet on light. Text tints (`--soft-*`), menus, tooltips, input wells and the sidebar each have a value per theme. |
| Always dark | The marketing site (`.mk`) and the artwork on the login page stay dark in both themes. |

| Check | Result |
| --- | --- |
| Browser, light | Home, Apps, an app page, Calendar, Insights, Plan and billing, the search palette, login and phone Home. Text and surfaces readable; no sideways scroll on the phone. |
| Browser, dark | Home after switching; the choice survives a reload. |
| Fixed during checks | Inputs and chips were grey on light (now white wells). The landing heading inherited dark text (now always light there). The logo word was white on white (now dark on light). |
