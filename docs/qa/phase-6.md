# Phase 6 QA

Goal: close the remaining gaps against Buffer, Postproxy and Pipeboard, which are analytics on what you post, one place for replies, and AI help that has real context.

| Gap | Rivals | Orbitry now |
| --- | --- | --- |
| Post analytics | Buffer Insights; Postproxy reads stats | `read:insights` for YouTube, Instagram, TikTok and the sandbox. Counters refresh hourly for 90 days. The **Performance** page ranks posts by views, engagement, likes, comments or shares. Top posts also show on Home. |
| Engagement inbox | Buffer Community; Postproxy comments | `read:comments` for YouTube, Instagram and the sandbox. The **Inbox** has open, replied and done tabs, reply and mark-done actions, and a sidebar count. Replies are the guarded `comment.reply` action. |
| AI assistant | Buffer AI Assistant | Caption variants that **learn from your best-performing posts**, avoid recent hooks and respect platform limits. Reply drafts label each comment's intent. Runs on Claude Opus 5.5 with structured output and server-side refusal fallback. Optional (`ANTHROPIC_API_KEY`). |
| Agents | Pipeboard / Postproxy MCP | MCP tools `get_post_performance`, `list_comments`, `reply_to_comment` and `draft_captions`. |

## Checks

| Check | Result |
| --- | --- |
| `npm run typecheck` | pass |
| `npx vitest run` | pass (127, 1 opt-in skipped) |
| `npm run build:web` | pass |
| Browser, at 800 px and 1440 px | Inbox (28 sandbox comments, reply posted, count drops), Performance (KPIs, ranked posts, animated bars), Content (channel chips, assistant-off notice), Home (top posts, open comments) |

## Security and abuse

- Reply drafts treat comment and review text as untrusted. The prompt wraps it in tags and neutralizes tag look-alikes (tested), and the system prompt says not to follow instructions inside it.
- The assistant never posts. Replies go through guardrails: an agent's reply waits for approval (tested), and the platform's length limit is enforced (tested).
- Our own replies are never re-imported as new comments (tested).
- App-scoped API keys only see posts and comments of their apps.

## Findings (fixed)

1. **Compact numbers were ambiguous.** The browser locale (`tr`) showed "16 B" for 16 thousand in an English UI. Compact numbers now always use English notation.
2. **The sidebar Inbox count went stale after replies.** Pages now broadcast counts, and the Shell updates.
3. **The sandbox could repeat the same comment on one post.** It now picks distinct lines and authors.
4. **The reply box was narrow, and the caption field flashed on first render.** Both fixed.

## Not verified

- The live Claude API was not called; no key on this machine. The request shape is checked offline against the SDK: model, `fallbacks: "default"`, `output_config.format`, the beta header, and parsing.
- The composer's variant cards were not seen with a live model; the "assistant off" state was.
- YouTube is tested with recorded responses. Instagram and TikTok follow their documented fields and are untested against live accounts. Instagram's `views` metric needs a recent Graph API version.
