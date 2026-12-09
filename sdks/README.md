# Orbitry in-app SDKs (MMP-lite)

First-open attribution without advertising ids, fingerprinting or an ATT prompt.

| Channel | How it is matched |
| --- | --- |
| Orbitry links (`/l/:slug`) on Android | The click id rides in the Play Install Referrer: exact match |
| Google Ads / UTM on Android | Play Install Referrer (`gclid`, `utm_*`) |
| Apple Ads | AdServices token, checked against Apple's attribution API |
| Other iOS ad networks | SKAdNetwork postbacks (aggregate, delayed by Apple) |
| Everything else | Organic |

iOS installs from Orbitry links are not matched one by one. iOS has no install referrer and Orbitry does not fingerprint. Links still count clicks, and universal links still hand the in-app path to apps that are already installed.

## Setup

1. In the dashboard open the app, then **SDK**. Copy the ingest key. It is publishable and can only report installs for that app.
2. For deep links, set the Apple team id and the Android signing certificate SHA-256 on the app. Orbitry then serves `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json`.

### iOS (Swift Package: `sdks/ios`)

```swift
Orbitry.shared.start(ingestKey: "orbp_…", endpoint: URL(string: "https://orbitry.example.com")!) { a in
    if let path = a.deepLinkPath { router.open(path) }
}
// Universal links:
.onOpenURL { url in Orbitry.shared.handle(url: url) { path in path.map(router.open) } }
// SKAdNetwork 4, e.g. when a trial starts:
Orbitry.shared.updateConversionValue(10, coarse: "medium")
```

Info.plist: `NSAdvertisingAttributionReportEndpoint` = `https://orbitry.example.com`, so Apple sends copies of winning SKAN postbacks to Orbitry. Add the associated domain `applinks:orbitry.example.com`.

### Android (`sdks/android`, module `:orbitry`)

```kotlin
Orbitry.start(this, "orbp_…", "https://orbitry.example.com") { a -> a.deepLinkPath?.let(router::open) }
// App Links (in the activity):
Orbitry.handle(intent.data) { path -> path?.let(router::open) }
```

Add an `autoVerify` intent filter for `https://orbitry.example.com/l/`.

> The SDK sources follow the server contract that `tests/attribution.test.ts` checks. They are not built in this repo's CI yet.
