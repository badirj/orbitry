# Writing a connector

A connector teaches Orbitry how to talk to one platform. It lives in `packages/connectors/<id>` and is registered in `packages/registry/src/index.ts`.

## Shape

```ts
import { defineConnector, utcDay } from '@orbitry/connector-sdk';
import { z } from 'zod';

export const example = defineConnector({
  id: 'example',
  name: 'Example Ads',
  description: 'Spend, impressions and installs from Example Ads.',
  capabilities: ['read:metrics'],
  scope: 'app',                       // the connection belongs to one app
  credentialsSchema: z.object({ token: z.string() }),   // stored encrypted
  configSchema: z.object({ accountId: z.string() }),    // stored as plain JSON

  async testConnection({ credentials, fetch }) { /* throw on bad credentials */ },

  async sync({ credentials, config, range, fetch }) {
    // range.from / range.to are inclusive UTC days
    return {
      metrics: [
        { date: '2026-12-01', metric: 'spend', value: 120.5, mode: 'set', campaignId: '123' },
      ],
    };
  },
});
```

## Rules

- **Use canonical metrics.** Names come from `METRICS` in `@orbitry/connector-sdk`. Need a new one? Add it there with its kind (`flow` or `gauge`) and unit.
- **`set` vs `increment`.** Pulled daily totals use `set`, so re-syncing a day is idempotent. Webhook events use `increment`; the core drops duplicate deliveries by `externalId`.
- **Money is USD.** Convert before returning, or use a source field that is already in USD.
- **Dimensions.** `platform` (`ios`, `android`, `web`, `other`), `country` (ISO alpha-2), `campaignId`. Leave out what you do not know.
- **No secrets in logs or errors.** Errors bubble up into `lastError`, which users and agents can read.
- **Use the injected `fetch`.** Tests replace it; see `tests/api.test.ts`.
- **Webhooks must authenticate.** Throw `ConnectorAuthError` when the shared secret or signature does not match.

## Testing

Put unit tests next to the code (`src/*.test.ts`). Map platform payloads with a pure function (like `mapEvent` in the RevenueCat connector) so the mapping is easy to test without HTTP.
