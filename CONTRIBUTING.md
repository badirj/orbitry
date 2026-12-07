# Contributing

Thanks for helping. A few ground rules:

1. Open an issue before large changes so we can agree on the shape.
2. `npm test` and `npm run typecheck` must pass.
3. Schema changes: edit `packages/db/src/schema.ts`, then run `npm run db:generate` and commit the migration.
4. New platform? Read [docs/connectors.md](docs/connectors.md). Connectors are the best first contribution.
5. Anything that spends money or publishes content on a user's behalf must go through scopes, and later the approval queue. Never add a write path that bypasses the audit log.

By contributing you agree that your contributions are licensed under the license of the package you change (AGPL-3.0 for the core, MIT for the SDK and connectors).
