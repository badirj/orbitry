# Writing a connector

A connector teaches Orbitry one platform: how to check credentials, what to pull on a sync, and optionally how to act (pause campaigns, reply to reviews, publish posts). Built-in connectors live in `packages/connectors/*`. Community connectors are ordinary npm packages that a server loads at boot.

## Start

```bash
npm run connector:new -- my-network "My Network" "Your name"
npx vitest run connectors-local/my-network
ORBITRY_CONNECTORS=./connectors-local/my-network/src/index.ts npm run dev
```

The scaffold is a working connector with a contract test. Change the URLs and mapping, and keep the test green.

## The contract

`defineConnector({...})` from `@orbitry/connector-sdk`:

| Field | Notes |
| --- | --- |
| `id` | 2–41 characters: lowercase letters, digits, dashes. Unique on the server. A clash fails boot. |
| `name`, `description`, `category`, `author`, `version`, `docsUrl` | Shown in the dashboard's Connectors page and to agents. `category` is one of `ads`, `stores`, `analytics`, `attribution`, `revenue`, `publishing`, `other`. |
| `scope` | `app`: the connection belongs to one app, which is the usual case. `workspace`: one connection covers many apps. |
| `credentialsSchema` | zod. Secrets are stored encrypted and never returned. Use `.describe()`, because the dashboard shows it as the field hint. |
| `configSchema` | zod. Non-secret settings, such as account ids. |
| `capabilities` | What it does. Each one needs its implementation, which `checkConnector` enforces. |
| `testConnection` | Throw `ConnectorAuthError` for bad credentials, with a message a person can act on. |
| `sync({range})` | Return `{ metrics, campaigns?, reviews? }` for the UTC days in `range`. Use `mode: 'set'` for synced numbers. `lookbackDays` re-pulls recent days that platforms revise. |
| `campaignActions` | `setStatus`, `setDailyBudget`, `createCampaign`, plus `listAds` (your ads with performance) and `setAdStatus`. Every write goes through Orbitry's guardrails and approvals first. |
| `adLibrary.search` | Public ads from a transparency library (capability `read:ad_library`): terms or advertiser ids in, `LibraryAd[]` out. Orbitry filters out other advertisers' keyword hits and stores the rest per competitor. |
| `reviewActions`, `publisher`, `handleWebhook` | Review replies, content publishing, and push events. |
| `publisher.insights(ids)` | Lifetime counters for published posts (capability `read:insights`): views, reach, likes, comments, shares, saves, watch time. Leave out what the platform lacks. Up to 50 ids per call. |
| `publisher.comments` | `list`, `reply` and `maxReplyLength` (capability `read:comments`). Return top-level comments; mark the account's own with `mine: true`. Replies go through guardrails as `comment.reply`. |

Metric names come from `METRICS` in the SDK, such as `spend`, `ad_installs`, `revenue` and `active_users`. Orbitry has one vocabulary on purpose, so that rules, dashboards and agents work across platforms. If you need a new metric, propose it upstream.

## Data rules

- **`set` vs `increment`.** Pulled daily totals use `set`, so syncing a day again is idempotent. Webhook events use `increment`. The core drops duplicate deliveries by `externalId`.
- **Money is USD.** Convert before returning, or use a source field that is already in USD. For accounts billed in another currency, ask for `fxRateToUsd` in config; see `usdMultiplier`.
- **Dimensions.** `platform` (`ios`, `android`, `web`, `other`), `country` (ISO alpha-2, upper case) and `campaignId`. Leave out what you do not know.
- **No secrets in logs or errors.** Errors bubble up into `lastError`, which users and agents can read.
- **Webhooks must authenticate.** Throw `ConnectorAuthError` when the shared secret or the signature does not match. Use `safeEqual` for comparisons.
- **Test the mapping without HTTP.** Map platform payloads in a pure function, like `mapEvent` in the RevenueCat connector, and unit-test it next to the code.

## Rules for community connectors

- **Use the `fetch` you are given.** It blocks private network addresses unless the operator allows them. Do not import an HTTP client that bypasses it.
- **Keep secrets in `credentialsSchema`.** Anything in config is shown in the dashboard and the API.
- **Be idempotent.** A sync can run again for the same days at any time.
- **Return readable errors.** They are shown to the user and to agents as the connection's last error.
- **Read before you write.** Actions should do exactly one change and return what changed, because Orbitry logs it in the audit trail.

A community connector runs inside the Orbitry server with the server's permissions. Operators should review the code of any package before adding it to `ORBITRY_CONNECTORS`, as they would with any dependency.

## Checks

`checkConnector(def)` lists contract problems, and the server refuses to boot with an invalid connector. `checkSyncResult(result, range)` checks what `sync` returns: known metrics, `YYYY-MM-DD` dates inside the range, finite numbers, and ISO country codes.

## Publish

Publish to npm with the keyword `orbitry-connector`, so it appears in [the npm search the dashboard links to](https://www.npmjs.com/search?q=keywords:orbitry-connector). To ship it built in, open a PR that moves it under `packages/connectors/` and registers it in `packages/registry`.

## When there is no connector yet

The built-in **Custom source** takes numbers from any tool without code: a CSV dropped on the app page,
or JSON or CSV pushed to its webhook with `Authorization: Bearer <token>`. JSON is
`{"rows":[{"date":"2026-12-01","metric":"spend","value":120.5,"source":"moloco","campaign":"c1","country":"US","platform":"ios"}]}`;
CSV is either long (`date,metric,value`, plus optional `platform,country,source,campaign`) or wide
(`date` plus one column per metric). Metric names come from the catalog in `@orbitry/connector-sdk`.
Rows replace the numbers for their day, so sending a corrected file is safe. Write a real connector
when a tool has a stable reporting API.
