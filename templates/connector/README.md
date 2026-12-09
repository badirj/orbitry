# __NAME__ connector for Orbitry

```bash
npm install
npx vitest run          # contract and mapping tests
```

Use it in an Orbitry server:

```bash
ORBITRY_CONNECTORS=orbitry-connector-__ID__ npm run dev     # published package
ORBITRY_CONNECTORS=./path/to/this/folder/src/index.ts npm run dev   # local checkout
```

Publish it to npm with the `orbitry-connector` keyword so it shows up for others. See Orbitry's `docs/connectors.md`.
