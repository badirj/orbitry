# Phase 9 QA

Goal: Orbitry should feel finished on first use. That means onboarding, an app switcher, brand logos, a view of connected agents, and a design pass.

| Gap | Before | Now |
| --- | --- | --- |
| First run | An empty Home page with a sandbox button | A three-step onboarding: search the App Store and pick your app (icon and store id filled in), pick data sources from a logo grid, connect an AI agent. Any page redirects here while the workspace has no apps. |
| Choosing an app | A dropdown on each page | A switcher in the top-left that keeps the choice across pages. Home KPIs, App Store and Competitors follow it. |
| Logos | Connectors were text only | Brand marks for 13 services from Simple Icons (CC0). Brands it does not carry get a colored monogram. Shown on Connectors, onboarding, app pages and app cards. |
| Adding a source | A select box | A logo picker; `?connect=<id>` opens a connector's form directly. |
| Agents | A JSON snippet on the API keys page | An **AI agents** page: per-client setup (Claude Code, Claude Desktop, Cursor, other) with the key filled in and a copy button, live "waiting for connection", and connected clients with name and version, last seen, tool-call count and last tool. |
| Design | Purple aurora, glyph icons, system font | Inter, Lucide icons, neutral surfaces, calmer glow, consistent buttons and inputs, and app cards with 30-day numbers and connected-source logos. |

## Checks

| Check | Result |
| --- | --- |
| `npm run typecheck` | pass |
| `npx vitest run` | 148 passed, 1 skipped |
| `npm run build:web` | pass |
| Browser, desktop and 375 px | Onboarding: searched "Streaks", picked it, connector grid with logos, agent step. Switcher: picked an app, and Home showed that app only. Agents: created a key and sent a real MCP initialize and tools/call with it; the page showed "claude-code 2.1.0", 1 tool call, last tool `list_apps`. Apps grid on mobile has no overflow. |

## Security

- MCP tracking stores only the client name and version the client sends, the tool name, a count and a timestamp. It never stores arguments or results. It parses a copy of the body; the MCP transport still validates the request.
- The agents page shows a new key once, as before. The list endpoint still strips the key hash (tested).

## Findings (fixed)

1. On phones with a light system theme, the bottom tab bar turned white on a dark page.
2. The setup page linked to the old Apps form. It now goes to onboarding.

## Not verified

- Claude Desktop through `mcp-remote` against a real Claude Desktop install. The initialize payload was simulated with the client name Claude Code sends.

## Redesign of the remaining pages

- **Every page:** an icon-and-section label above the title, taken from the navigation.
- **Empty states:** one shared empty-state design.
- **Sign-in:** split layout. The form sits on the left; on the right, connector logos orbit the Orbitry mark.
- **Content:**
  - Channel picker with logos.
  - Live phone preview of the caption.
  - One-button upload.
  - Posts show a logo for each platform.
- **Approvals:**
  - Segmented status tabs.
  - An icon for who asked: agent, rule or teammate.
  - Each change shown as from → to.
- **Reviews:**
  - Average rating with a bar chart of ratings.
  - Store logo on each review.
  - Highlighted replies.
- **Rules:**
  - Each rule reads as "If … over … then …" tokens.
  - An on/off switch.
  - Icon buttons for actions.
- **Guardrails:** settings grouped by Spend, Approvals and Publishing, with switches and inputs that show their unit.
- **Team:** rows with avatars, and a one-line invite form.
- **API keys:** scopes chosen as chips, grouped into read, write and run.
- **App page:** campaigns show their network's logo.

Checked in the browser on desktop. Fixed during QA:
- A hydration mismatch in the sign-in orbit (rounding).
- The guardrail inputs did not align to the right.
- The scope chips stretched to fill the row.
