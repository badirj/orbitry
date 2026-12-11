# Phase 12 QA: brand and app identity

Goal: Orbitry should look like a product with its own identity, and every app should look like itself. No emoji anywhere.

| Change | What it is |
| --- | --- |
| Logo | A new mark: a planet with a tilted orbit passing in front of it and a glowing satellite. Drawn as SVG with gradients (`components/Brand.tsx`) and paired with an "Orbitry" wordmark. It appears in the sidebar (with a GitHub link), the mobile top bar, login, onboarding and invite pages. `app/icon.svg` is the favicon. |
| App colors | `lib/app-theme.ts` reads each app's store icon on a 32×32 canvas (store CDNs allow CORS). It buckets the pixels by hue, weighted toward vivid mid tones, and takes the main color and a second one. Grey icons get a muted palette; apps without an icon get colors derived from their name. The result is cached in localStorage. |
| App patterns | Each app gets one of 8 patterns from its id: grid, graph paper, dots, crosses, diagonal lines, isometric, orbit rings or waves. It always gets the same one. |
| Where they show | The page background behind every page shows the selected app's glow and pattern, fading out from the top. It cross-fades when you switch apps, and the default aurora fades out while an app is selected. App cards on Apps also use them, and so does the new hero banner on an app's page. The crumb icon and the app switcher take the app's color. |
| No emoji | 🏆 🎉 🔥 and every glyph used as an icon (✦ ↻ ⚠ ★ ☆ ▲ ▼ ▶ ⚡ ◎ ✓ ↗ ←/→ buttons) are now Lucide icons: Trophy, CheckCheck, Flame, Sparkles, RefreshCw, TriangleAlert, Star, ArrowUp/ArrowDown, Play, Zap, Check, ArrowUpRight, Chevron, and so on. Toasts have status icons, and the sandbox connector uses a flask icon. The sandbox's demo comments, the review-reply summaries and the video templates (check marks and rating stars, now SVG) are emoji-free too. |
| Assets | A GitHub logo was added (Simple Icons, CC0). |

## Checks

| Check | Result |
| --- | --- |
| `npm run typecheck` | pass |
| `npx vitest run` | 162 passed, 1 skipped |
| `npm run build:web` | pass |
| Emoji scan over web, core, API, MCP, connectors and video sources | none left (`→` remains only as text, e.g. "Settings → Developer") |
| Browser: Apps | Demo app is pink with crosses, Streaks orange with orbit rings, both read from their icons |
| Browser: Home and app page with Demo app selected | the background shows the pink cross pattern; the hero banner shows the icon at 64px |
| Browser: login | logo and wordmark render |

## Found and fixed during QA

- React 19's `useId` returns characters (`«r1»`) that break SVG `url(#id)` references, so the logo's planet did not render. The ids are now stripped down to safe characters.
