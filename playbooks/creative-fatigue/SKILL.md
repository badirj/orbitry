---
name: creative-fatigue
description: Find ad campaigns whose creatives are wearing out (CTR falling, CPI or CPM rising at stable spend) in Orbitry. Propose pauses or budget shifts, and render fresh video variants to replace them. Use when asked about creative fatigue, rising CPI, declining CTR, or "what should we refresh". Writes go through approvals.
---

# Creative fatigue check

## 1. Measure

Take the last 21 complete UTC days. Run `query_metrics` grouped by `campaign` and `date`, with `spend`, `impressions`, `clicks` and `ad_installs`. Join the result with `list_campaigns` (status active).

For each campaign with **at least $100 spend** in the window:
- compute **CTR** (clicks / impressions), **CPI** (spend / ad_installs) and **CPM** (spend / impressions × 1000);
- do this for the **last 7 days** and for the **14 days before**, from sums and never from averages of daily ratios.

Flag a campaign as **fatigued** when both of these hold:
- CTR fell by 20% or more, and
- CPI rose by 25% or more, or CPM rose by 25% or more while CTR fell.

Flag it as **watch** when only one of these holds.

Ignore campaigns with fewer than 1,000 impressions in either period. Say they lack data.

## 2. Explain

List fatigued campaigns first. Give one line each: name, platform, 7d vs prior CTR, CPI, spend share, and a one-phrase reason. A common cause is "same creative for 5+ weeks"; check it with `list_posts` and `list_assets` if the creative is known. Do not overclaim causes.

## 3. Act (each step is a request; use dryRun first)

- **Fatigued and above 2× the median CPI:** `pause_campaign`, with a reason that quotes the numbers.
- **Fatigued but still under the median CPI:** keep it running. Propose `set_campaign_budget` −30%, and refresh the creative.
- **Refresh:** `list_video_templates`, then `render_video` (`app-promo`). Use 3–5 new hooks that differ from the current angle: problem-first, social proof, feature demo. Add a `review-quote` variant from a recent 5★ review (`list_reviews`).
- **Guardrail:** if the campaign has no rule yet, `preview_rule` then `create_rule`: pause when 7-day CTR is below the threshold and spend exceeds X.

## Output

Give a table of fatigued and watch campaigns, the actions requested (with request ids from `list_action_requests`) and the renders started. End with one line on what the user approves.
