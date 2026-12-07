# Orbitry API (+ embedded scheduler) and web dashboard in one image.
FROM node:22-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/mcp/package.json apps/mcp/
COPY apps/worker/package.json apps/worker/
COPY apps/web/package.json apps/web/
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/
COPY packages/connector-sdk/package.json packages/connector-sdk/
COPY packages/registry/package.json packages/registry/
COPY packages/connectors/revenuecat/package.json packages/connectors/revenuecat/
RUN npm ci

FROM deps AS build
COPY . .
RUN npm run build:web

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app /app
EXPOSE 4000 3000
# Default command runs the API; the compose file runs the dashboard from the same image.
CMD ["npx", "tsx", "apps/api/src/server.ts"]
