---
name: review-triage
description: Triage recent App Store and Google Play reviews in Orbitry. Clusters complaints into themes, drafts replies in the reviewer's language within platform limits, and queues them for approval. Use when asked to handle, answer or summarize reviews.
---

# Review triage

1. `list_reviews` for the requested app and period (default: last 7 days, unanswered first).
2. Cluster the reviews into at most 5 **themes**: bugs, pricing or paywall, feature requests, praise, other. Count them, and quote one short example per theme.
3. Draft a reply for each review rated **1–3★**, plus 4–5★ reviews that ask a question:
   - Write in the reviewer's language. Be specific to what they said. No templates that sound like templates.
   - Never promise dates or refunds. Point billing issues to the store's refund flow.
   - Stay within platform limits: Google Play **350** characters, App Store **5,970**. Google Play replies are only possible for reviews from the last 7 days.
4. `reply_to_review` for each reply. Replies go to approvals unless the workspace auto-approves.
5. If one bug theme has 3 or more reviews, recommend a fix ticket and say what to tell users in release notes.

Output: the theme table, the number of replies queued (with request ids), and the top product insight in one sentence.
