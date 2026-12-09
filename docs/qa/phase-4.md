# Phase 4 QA

Scope:
- community connectors: loading, contract checks, scaffold;
- the Connectors marketplace page;
- agent playbooks as skills and MCP prompts.

## Checks

| Check | How | Result |
| --- | --- | --- |
| Typecheck | `npm run typecheck` | pass |
| Tests | `npx vitest run` (adds `marketplace`, `playbooks`, `docker`) | pass |
| Dashboard build | `npm run build:web` | pass |
| Scaffold, then boot | `npm run connector:new -- acme-stats "Acme Stats"`, its own tests (2/2), then the API with `ORBITRY_CONNECTORS=./connectors-local/acme-stats/src/index.ts` | pass; shown as Community on `/connectors` |
| Real MCP client | `listPrompts` returns the 4 playbooks, `getPrompt` appends the user's request, and every tool a playbook names exists | pass |
| Docker image build | Docker is not installed on the QA machine | **not run** |

## Findings (fixed)

1. **The Docker image was broken.** The deps stage copied only the Phase 1 manifests. The 15 connector packages added since then, plus `packages/video`, were missing before `npm ci`.
   - Fix: every workspace manifest is now listed. `tests/docker.test.ts` fails when a new workspace is not.
   - Optional `WITH_VIDEO=true` build arg installs the Chrome libraries that Remotion needs.
2. **Capabilities understated what connectors do.** Meta, Google Ads and TikTok Ads have campaign writes but did not declare `write:campaigns`, so the marketplace and agents could not see it.
   - Fix: declared on all three. `checkConnector` now checks both directions: a declared capability must be implemented, and an implemented one must be declared.
3. **Playbooks referenced tool arguments that did not exist.** `create_campaign` had no `dryRun`, and the launch playbook "scheduled" posts with `create_post`, which cannot schedule.
   - Fix: added `dryRun` to `create_campaign`. The playbook now schedules with `publish_post`'s `scheduledAt`.
   - A test checks every tool name a playbook mentions against a live MCP server.
4. **The authoring guide lost rules.** The rewrite of `docs/connectors.md` had dropped `set`/`increment`, USD, dimensions, secret handling and webhook authentication. They are restored.

## Known limits

- Community connectors run in-process with the server's permissions. There is no sandbox: operators must review packages, as they would any dependency (documented). They get the guarded `fetch`, but nothing stops a malicious package from importing its own HTTP client.
- The marketplace lists only installed connectors, and discovery is an npm keyword search. There is no hosted index yet.
- Playbooks are loaded at server start. Edits need a restart.
