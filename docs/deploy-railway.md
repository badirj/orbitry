# Deploying Orbitry on Railway

One Railway service runs the whole product from the repository's Dockerfile: the dashboard listens on
Railway's `$PORT`, and the API (with the sync scheduler) runs next to it on internal port 4000.
The dashboard forwards `/api/*` and the public API paths (`/webhooks`, `/l`, `/mcp`, `/sdk`, `/media`,
`/.well-known`, `/health`) to the API, so one domain serves everything. `railway.json` sets the start
command (`node scripts/start.mjs`) and the health check (`/health`).

## Steps

1. **Create the project.** In Railway choose New project > Deploy from GitHub repo and pick this repository.
   Railway reads `railway.json` and builds the Dockerfile.
2. **Add a database.** In the project choose New > Database > PostgreSQL. In the Orbitry service's
   Variables, add `DATABASE_URL` as a reference to `${{Postgres.DATABASE_URL}}`. Migrations run on start.
3. **Set the variables** on the Orbitry service:

   | Variable | Value |
   |---|---|
   | `ORBITRY_SECRET_KEY` | 32 random bytes: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Keep a copy: credentials stored in the database cannot be read without it. |
   | `ORBITRY_PUBLIC_URL` | The public address, such as `https://app.orbitry.co` (no trailing slash). Webhook URLs and tracking links are built from it, and cookies are marked secure when it starts with https. |
   | `ORBITRY_ALLOW_SIGNUP` | `false` until you want others to sign up. The first sign-up is always allowed: create your account right after the first deploy. |
   | `ANTHROPIC_API_KEY` | Optional, for the AI assistant. |

4. **Add the domain.** In the service's Settings > Networking, generate a Railway domain to test, then add
   the custom domain `app.orbitry.co`. Railway shows a CNAME record: add it at the domain registrar.
   HTTPS is issued automatically. Point the marketing site (`orbitry.co`) wherever it is hosted.
5. **Check it.** Open `https://app.orbitry.co/health` (it answers `{"ok":true}`), sign up, and add an app.

## Notes

- Without `DATABASE_URL` the service would use the embedded PGlite database on the container's disk,
  which Railway erases on every deploy. Use Postgres in production (or mount a volume and set
  `ORBITRY_DATA_DIR` to a folder on it).
- Webhooks (RevenueCat, Adapty, Custom source pushes) need the public URL, so they work only once the
  domain is live.
- Video templates need Chrome libraries: set the build argument `WITH_VIDEO=true` and `ORBITRY_VIDEO=remotion`.
- To run the API and the dashboard as two services instead, start the API with
  `npx tsx apps/api/src/server.ts` and the dashboard with `npx next start apps/web -p $PORT`, and set
  `ORBITRY_API_URL` on the dashboard to the API's private address (for example `http://api.railway.internal:4000`).
  Next.js reads it when the dashboard is built, so it must be set as a build variable too.
