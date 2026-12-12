# Orbitry API (+ embedded scheduler) and web dashboard in one image.
FROM node:22-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# Every workspace manifest (tests/docker.test.ts keeps this list complete).
COPY apps/api/package.json apps/api/
COPY apps/mcp/package.json apps/mcp/
COPY apps/worker/package.json apps/worker/
COPY apps/web/package.json apps/web/
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/
COPY packages/connector-sdk/package.json packages/connector-sdk/
COPY packages/registry/package.json packages/registry/
COPY packages/video/package.json packages/video/
COPY packages/connectors/adjust/package.json packages/connectors/adjust/
COPY packages/connectors/amplitude/package.json packages/connectors/amplitude/
COPY packages/connectors/app-store-connect/package.json packages/connectors/app-store-connect/
COPY packages/connectors/apple-ads/package.json packages/connectors/apple-ads/
COPY packages/connectors/appsflyer/package.json packages/connectors/appsflyer/
COPY packages/connectors/ga4/package.json packages/connectors/ga4/
COPY packages/connectors/google-ads/package.json packages/connectors/google-ads/
COPY packages/connectors/google-play/package.json packages/connectors/google-play/
COPY packages/connectors/instagram/package.json packages/connectors/instagram/
COPY packages/connectors/meta-ads/package.json packages/connectors/meta-ads/
COPY packages/connectors/posthog/package.json packages/connectors/posthog/
COPY packages/connectors/postiz/package.json packages/connectors/postiz/
COPY packages/connectors/revenuecat/package.json packages/connectors/revenuecat/
COPY packages/connectors/sandbox/package.json packages/connectors/sandbox/
COPY packages/connectors/meta-ad-library/package.json packages/connectors/meta-ad-library/
COPY packages/connectors/tiktok-ad-library/package.json packages/connectors/tiktok-ad-library/
COPY packages/connectors/tiktok-ads/package.json packages/connectors/tiktok-ads/
COPY packages/connectors/tiktok-content/package.json packages/connectors/tiktok-content/
COPY packages/connectors/youtube/package.json packages/connectors/youtube/
COPY packages/connectors/applovin-max/package.json packages/connectors/applovin-max/
COPY packages/connectors/applovin-ads/package.json packages/connectors/applovin-ads/
COPY packages/connectors/admob/package.json packages/connectors/admob/
COPY packages/connectors/unity-ads/package.json packages/connectors/unity-ads/
COPY packages/connectors/snapchat-ads/package.json packages/connectors/snapchat-ads/
COPY packages/connectors/adapty/package.json packages/connectors/adapty/
COPY packages/connectors/mixpanel/package.json packages/connectors/mixpanel/
COPY packages/connectors/stripe/package.json packages/connectors/stripe/
COPY packages/connectors/hardal/package.json packages/connectors/hardal/
COPY packages/connectors/custom/package.json packages/connectors/custom/
RUN npm ci

FROM deps AS build
COPY . .
RUN npm run build:web

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
# Video templates (ORBITRY_VIDEO=remotion) need Chrome Headless Shell libraries: docker build --build-arg WITH_VIDEO=true
ARG WITH_VIDEO=false
RUN if [ "$WITH_VIDEO" = "true" ]; then apt-get update && apt-get install -y --no-install-recommends libnss3 libdbus-1-3 libatk1.0-0 libgbm-dev libasound2 libxrandr2 libxkbcommon-dev libxfixes3 libxcomposite1 libxdamage1 libatk-bridge2.0-0 libpango-1.0-0 libcairo2 libcups2 && rm -rf /var/lib/apt/lists/*; fi
COPY --from=build /app /app
EXPOSE 4000 3000
# Default command runs the API; the compose file runs the dashboard from the same image.
CMD ["npx", "tsx", "apps/api/src/server.ts"]
