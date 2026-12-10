# syntax=docker/dockerfile:1.7
#
# Qorix — production image for a plain Linux server (no Cloudflare Workers).
#
# Build context = the Qorix repo root, this file lives at deploy/vps/Dockerfile:
#   docker build -f deploy/vps/Dockerfile -t qorix-app:latest .
# (docker-compose.yml in this folder does that for you.)

FROM oven/bun:1.2 AS build
WORKDIR /app

# 1) dependencies first, so the cache survives everyday code changes
COPY package.json bun.lock bunfig.toml ./
RUN bun install --frozen-lockfile

# 2) the rest of the source
COPY . .

# 3) Build-time patches.
#    The generated Supabase client and the hard-coded production domain are
#    baked into the browser bundle by `vite build`, so they must be rewritten
#    BEFORE the build — a runtime env var cannot change them.
ARG SITE_URL=https://qorixlab.com
ARG SUPABASE_PUBLIC_URL=https://api.qorixlab.com
ARG SUPABASE_ANON_KEY

# The repo's own .env carries the OLD cloud project's VITE_ values and Vite
# inlines them into the bundle (client + server). Real environment variables
# take precedence over .env files, so pin them to the new stack here.
ENV VITE_SUPABASE_URL=${SUPABASE_PUBLIC_URL} \
    VITE_SB_URL=${SUPABASE_PUBLIC_URL} \
    VITE_SUPABASE_PUBLISHABLE_KEY=${SUPABASE_ANON_KEY} \
    VITE_SUPABASE_PROJECT_ID=qorixlab \
    SUPABASE_URL=${SUPABASE_PUBLIC_URL}
RUN set -eux; \
    sed -i -E "s|^(const SUPABASE_URL = ).*|\1\"${SUPABASE_PUBLIC_URL}\";|" src/integrations/supabase/client.ts; \
    sed -i -E "s|^(const SUPABASE_PUBLISHABLE_KEY = ).*|\1\"${SUPABASE_ANON_KEY}\";|" src/integrations/supabase/client.ts; \
    sed -i -E "s|^(export const PRODUCTION_SITE_URL = ).*|\1\"${SITE_URL}\";|" src/lib/site-url.ts; \
    sed -i -E 's|process\.env\["SB_URL"\] \?\? process\.env\["SUPABASE_URL"\]|process.env["SUPABASE_PUBLIC_URL"] ?? process.env["SB_URL"] ?? process.env["SUPABASE_URL"]|' src/lib/premium-artwork.server.ts; \
    sed -i -E 's|if \(!origin\.endsWith\("\.supabase\.co"\)\)|if (!origin.startsWith("https://"))|' src/lib/premium-artwork.server.ts; \
    sed -i -E 's|if \(!publicOrigin\.endsWith\("\.supabase\.co"\)\)|if (!publicOrigin.endsWith(".supabase.co") \&\& !publicOrigin.endsWith("api.qorixlab.com"))|' src/lib/website-premium-icons.server.ts; \
    sed -i -E 's|!url\.hostname\.endsWith\("\.supabase\.co"\)|(!url.hostname.endsWith(".supabase.co") \&\& url.hostname !== "api.qorixlab.com")|' src/lib/website-premium-icons.ts; \
    grep -n 'SUPABASE_URL\|SUPABASE_PUBLISHABLE_KEY' src/integrations/supabase/client.ts | head -4; \
    grep -n 'PRODUCTION_SITE_URL' src/lib/site-url.ts | head -2

# 4) One HTTP entry point for the background jobs Cloudflare used to start from
#    its `scheduled()` trigger. The cron container in docker-compose.yml calls it.
COPY deploy/vps/patches/cron-run.ts src/routes/api/public/cron/run.ts

# 5) Build for Node instead of Cloudflare Workers.
#    Output: .output/server/index.mjs  +  .output/public
ENV NITRO_PRESET=node-server
RUN bun run build

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0
COPY --from=build /app/.output ./
EXPOSE 3000
CMD ["node", "server/index.mjs"]
