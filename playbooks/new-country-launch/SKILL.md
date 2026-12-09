---
name: new-country-launch
description: Plan and stage an app's launch in a new country with Orbitry. Covers a market check from existing data, a paused test campaign, a tracking link, localized posts, and a guardrail rule. Use when the user wants to launch, test or expand into a country or region. Everything is created paused or as a request for approval.
---

# New country launch

Inputs:
- **app**: if not given, ask, or pick the only app.
- **country**: ISO alpha-2. Ask if it is missing.
- **test budget**: USD per day. Default $30. Never above the workspace guardrail.

Everything you create starts **paused** or as a **request**: the user approves in Orbitry. Use `dryRun: true` first wherever a tool offers it.

## 1. Market check (read)

- Run `query_metrics` grouped by `country` for the last 28 days, with `installs`, `revenue`, `trials_started` and `active_users`.
  - Does the country already have organic traction?
  - Compare it with the app's top countries on revenue per install.
- Run `list_reviews` and filter to the country's territory: are there existing users there, and what do they say?
- Run `list_connectors` and `list_connections` to see which ad networks can launch here (connectors with `createCampaign`).

Write a 5-line market brief: traction, comparable countries, risk, recommended network, and a go or no-go.

## 2. Creative

- Run `list_assets` to see what exists.
- If there is no strong vertical video, run `list_video_templates`, then `render_video` with `app-promo`. Use 3 hook variants in the country's main language, and keep it native and short.
- Wait for the renders with `list_video_renders`.

## 3. Test campaign (write, needs approval)

`create_campaign` with:
- the recommended network's connection;
- `countries: [country]`;
- the test budget;
- the best creative;
- a name like `<App> | <CC> | launch test | <yyyy-mm>`.

Call it with `dryRun: true` first, then for real. It is created **paused** and goes to approvals.

## 4. Measurement

If the app has the Orbitry SDK (`get_app_overview` shows `attributed_installs`), point out that organic and social traffic should use an Orbitry tracking link with `source` set to the channel. They create it in the dashboard, on the app page under Links.

## 5. Guardrail rule

Run `preview_rule`, then `create_rule`, for the new campaign: pause it if spend reaches 3 × the test budget with CPI above 2 × the app's average. This caps the downside while nobody is watching.

## 6. Social

`create_post` with the best rendered video, a localized caption and the publishing connections (`list_connections`). Then `publish_post` with `scheduledAt` set to launch day at 18:00 local time, converted to a UTC ISO timestamp. That is a request: it waits for approval when the workspace requires it.

## Output

Give the market brief, then a checklist of what was created. Include each id, and its status (pending approval or scheduled). End with what the user must do: approve, and any missing connection.
