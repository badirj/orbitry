# Phase 3 QA

Scope:
- analytics connectors (Adjust, PostHog, Amplitude, GA4);
- campaign creation from the asset library;
- Remotion video templates;
- MMP-lite attribution (SDK installs, links, SKAdNetwork, deep links).

## Checks

| Check | How | Result |
| --- | --- | --- |
| Typecheck (root + video package) | `npm run typecheck` | pass |
| Unit and integration tests | `npx vitest run` | pass (1 opt-in real-render test skipped by default) |
| Real Remotion render | `ORBITRY_TEST_RENDER=1` test, `npm run video:smoke`, live API run with 2 hook variants and a screen recording | pass; frames checked by eye |
| SKAN signature check | Apple's two signed SKAN 4 examples verify; tampered ones fail | pass |
| Dashboard | `npm run build:web`; in the browser: create a link, simulated click to Android install shows up as `link_click`, Video Studio "off" state | pass, no console errors |

## Findings (all fixed in this phase)

1. **SSRF through connector config.** A user-set host, such as self-hosted PostHog `http://169.254.169.254`, sent the server's requests into the private network. Connector error messages could then echo the responses.
   - Fix: connectors now get a guarded `fetch` that refuses non-HTTP and private addresses.
   - `ORBITRY_ALLOW_PRIVATE_HOSTS=true` lets them through for self-hosted analytics on a LAN.
2. **SSRF and local file reads through video props.** `iconUrl` and `mediaUrl` were loaded by headless Chrome on the server, so `file:` URLs and private hosts were reachable.
   - Fix: URL props must be library assets (signed URLs) or public http(s).
3. **Replayable click ids.** One Play referrer could be replayed with many device ids to mint "exact" link installs.
   - Fix: a click is claimed atomically by one install. Replays fall back to a referrer (UTM) match.
4. **SKAN postbacks went to whoever typed the App Store id.** On a shared server, a second workspace could register another company's App Store id and receive its postbacks.
   - Fix: when an id is claimed more than once, only the app with a working App Store Connect connection gets them. Otherwise the postback is stored unassigned.
5. **Unbounded public writes.** `/l/:slug` and the SKAN endpoint now have per-IP limits, which are generous because of carrier NAT. `/sdk/*` already had them.

Locked in by `tests/qa-phase3.test.ts`.

## Known limits

- Host checks are lexical: DNS rebinding and redirects to private IPs need network egress rules in production.
- SDK installs come from a publishable key, so a determined attacker can post fake first opens, as with every client-side MMP. Treat `attributed_installs` as directional, and use store and ad-network numbers for billing.
- Apple Ads lookups run inside the SDK request and can take up to about 10 s on Apple 404 retries.
- iOS link installs are not matched one by one, because there is no referrer and no fingerprinting. They count as organic, or Apple Ads, or SKAN.
- The Swift and Kotlin SDK sources were not compiled here, because the toolchains are missing. They follow the server contract the tests check.
- `apple-app-site-association` lists every app on the server. On a shared cloud, links should move to a per-workspace subdomain (Phase 4 or Cloud).
