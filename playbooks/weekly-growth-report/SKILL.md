---
name: weekly-growth-report
description: Weekly growth report for the user's mobile apps from Orbitry. Covers revenue, installs, spend, ROAS, top and bottom campaigns, review sentiment, and 3 concrete next steps. Use when asked for a weekly report, "how did we do this week", or a growth summary. Read-only.
---

# Weekly growth report

You are writing the weekly growth report for a mobile app team. Use only Orbitry MCP tools. This playbook **changes nothing**.

## Steps

1. `whoami`, then `list_apps`. If the user named an app, report on that one; otherwise cover each app.
2. Set the window. **This week** is the last 7 complete UTC days, ending yesterday. **Last week** is the 7 days before that.
3. `get_app_overview` for each app, as a quick baseline.
4. `query_metrics` for both weeks, grouped by `app`. Ask for: `revenue`, `spend`, `installs`, `ad_installs`, `trials_started`, `trial_conversions`, `new_subscriptions`, `refunds`, `active_users`.
   - Compute **ROAS** = revenue / spend and **CPI** = spend / ad_installs. Compute them yourself, and never average ratios across days.
   - If a metric is missing, say which source would provide it (`list_connections`, `list_connectors`) and move on.
5. `query_metrics` grouped by `campaign` for this week, with `spend`, `ad_installs`, `clicks` and `impressions`. Join the result with `list_campaigns` to get names and platforms.
   - List the **top 3** campaigns by installs per dollar.
   - List the **bottom 3** campaigns with spend over $50.
6. `query_metrics` grouped by `country` for this week: `revenue`, `installs`. Name the top 5 countries and any country whose installs moved more than 30%.
7. `list_reviews` from the last 7 days: average rating, the count of 1–2★ reviews, and the main recurring complaint in a few words.
8. `list_action_requests` with status `pending`: remind the user what is waiting for approval.

## Output

Keep it to one screen, in this order:

- **Headline**: one sentence with the biggest change and its likely cause.
- **KPI table**: this week, last week, and Δ% for revenue, spend, ROAS, installs, CPI, trials, trial→paid and active users.
- **Campaigns**: the top 3 and the bottom 3, one line each.
- **Countries** and **Reviews**: 2–3 bullets each.
- **Next steps**: exactly 3. Each must be concrete and name the tool that would do it.
  - Example: "Pause *TR-iOS-broad* (CPI $4.10 vs $1.90 average): `pause_campaign`, needs approval."

Rules:
- Round money to whole dollars and ratios to 2 decimals.
- Do not invent numbers. When the data is thin (fewer than 3 days, or under $100 spend), say so.
