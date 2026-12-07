# The exact Node.js version from .nvmrc: the build fails if another one is installed.
ARG NODE_VERSION=24.22.2
# feat-207 (L-18). The base image is pinned by digest (Dependabot, ecosystem `docker`, moves
# it), and Node comes from the NodeSource apt repository added by hand: the signing key is
# checked against this hash, and apt checks the packages against the key. Before, the
# NodeSource setup script was piped into bash as root. When NodeSource replaces the key the
# build stops here: compare the new key with their announcement, then update the hash
# (`curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | sha256sum`).
ARG NODESOURCE_ASC_SHA256=b42e0321dabdc24e892115da705cf061167eac12a317f23d329862d0aa0a271d

FROM ubuntu:24.04@sha256:562111b88caa79c71391c0c4d3c2114a7d5c35915c20561fd893cb1e07929e6b AS builder
WORKDIR /app

# Node.js 24 and the required tools
ARG NODE_VERSION
ARG NODESOURCE_ASC_SHA256
RUN apt-get update && apt-get install -y \
    curl \
    ca-certificates \
    && install -d -m 0755 /etc/apt/keyrings \
    && curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key \
        -o /etc/apt/keyrings/nodesource.asc \
    && echo "${NODESOURCE_ASC_SHA256}  /etc/apt/keyrings/nodesource.asc" | sha256sum -c - \
    && echo "deb [signed-by=/etc/apt/keyrings/nodesource.asc] https://deb.nodesource.com/node_24.x nodistro main" \
        > /etc/apt/sources.list.d/nodesource.list \
    && printf 'Package: nodejs\nPin: origin deb.nodesource.com\nPin-Priority: 600\n' \
        > /etc/apt/preferences.d/nodejs \
    && apt-get update \
    && apt-get install -y nodejs=${NODE_VERSION}-1nodesource1 \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/* \
    && test "$(node -v)" = "v${NODE_VERSION}"

# corepack provides pnpm
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate

# Manifests for the dependency install
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/backend/package.json ./packages/backend/
COPY packages/shared/package.json ./packages/shared/
COPY packages/frontend/package.json ./packages/frontend/

RUN pnpm install --frozen-lockfile

COPY . .

# Vite env for the build stage, passed before the frontend build.
# API_PATH_PREFIX is the one the container runs with: vite.config.ts bakes it into the bundle
# (feat-153, feat-192; .env does not reach the image). An empty value means the `api` prefix.
ARG API_PATH_PREFIX
ARG VITE_BASE_URL
ARG VITE_SENTRY_DSN
ARG VITE_SENTRY_ENABLED
ARG VITE_SENTRY_ENVIRONMENT
ARG VITE_SENTRY_RELEASE
ARG VITE_SENTRY_TRACES_SAMPLE_RATE
ARG VITE_SENTRY_REPLAYS_SESSION_SAMPLE_RATE
ARG VITE_SENTRY_REPLAYS_ON_ERROR_SAMPLE_RATE

ENV API_PATH_PREFIX=$API_PATH_PREFIX \
    VITE_BASE_URL=$VITE_BASE_URL \
    VITE_SENTRY_DSN=$VITE_SENTRY_DSN \
    VITE_SENTRY_ENABLED=$VITE_SENTRY_ENABLED \
    VITE_SENTRY_ENVIRONMENT=$VITE_SENTRY_ENVIRONMENT \
    VITE_SENTRY_RELEASE=$VITE_SENTRY_RELEASE \
    VITE_SENTRY_TRACES_SAMPLE_RATE=$VITE_SENTRY_TRACES_SAMPLE_RATE \
    VITE_SENTRY_REPLAYS_SESSION_SAMPLE_RATE=$VITE_SENTRY_REPLAYS_SESSION_SAMPLE_RATE \
    VITE_SENTRY_REPLAYS_ON_ERROR_SAMPLE_RATE=$VITE_SENTRY_REPLAYS_ON_ERROR_SAMPLE_RATE

# 1. Build shared (a dependency of frontend and backend)
RUN pnpm --filter shared build

# 2. Build frontend
RUN pnpm --filter frontend build

# 3. Build backend
RUN pnpm --filter backend build

# 4. Copy the frontend build into the backend public folder
RUN rm -rf packages/backend/public && \
    cp -r packages/frontend/dist packages/backend/public

# 5. Only what runs goes into the image (feat-332). Node resolves `shared` through the `import`
# condition of its exports (.js) and never reads .d.ts; nothing consumes source maps (no
# --enable-source-maps, no source-map-support, no Sentry upload); build info is for tsc only
# (shared keeps its own in dist/ on purpose: a composite project is judged up to date by it,
# so it must go when dist/ goes). The known non-runtime kinds are deleted by name, so a .js is never
# dropped; the check then fails the build if any other kind of file appears, to be decided on.
RUN find packages/shared/dist packages/backend/dist -type f \
        \( -name '*.d.ts' -o -name '*.map' -o -name '*.tsbuildinfo' \) -delete \
    && extra="$(find packages/shared/dist packages/backend/dist -type f ! -name '*.js')" \
    && if [ -n "$extra" ]; then echo "unexpected files in dist:"; echo "$extra"; exit 1; fi


# --- Stage 2: production ---
FROM ubuntu:24.04@sha256:562111b88caa79c71391c0c4d3c2114a7d5c35915c20561fd893cb1e07929e6b AS production
WORKDIR /app

# Node.js 24 and the required tools
ARG NODE_VERSION
ARG NODESOURCE_ASC_SHA256
RUN apt-get update && apt-get install -y \
    curl \
    ca-certificates \
    && install -d -m 0755 /etc/apt/keyrings \
    && curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key \
        -o /etc/apt/keyrings/nodesource.asc \
    && echo "${NODESOURCE_ASC_SHA256}  /etc/apt/keyrings/nodesource.asc" | sha256sum -c - \
    && echo "deb [signed-by=/etc/apt/keyrings/nodesource.asc] https://deb.nodesource.com/node_24.x nodistro main" \
        > /etc/apt/sources.list.d/nodesource.list \
    && printf 'Package: nodejs\nPin: origin deb.nodesource.com\nPin-Priority: 600\n' \
        > /etc/apt/preferences.d/nodejs \
    && apt-get update \
    && apt-get install -y nodejs=${NODE_VERSION}-1nodesource1 \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/* \
    && test "$(node -v)" = "v${NODE_VERSION}"

# corepack provides pnpm. COREPACK_HOME is outside /root so that the app user
# (one-shot `pnpm db:migrate`) uses the already downloaded pnpm without the network.
ENV COREPACK_HOME=/opt/corepack \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate \
    && chmod -R a+rX /opt/corepack

# An unprivileged user (code-issues item 29). pnpm needs the home directory for its
# cache in one-shot migration runs.
RUN groupadd --system app \
    && useradd --system --gid app --create-home --home-dir /home/app --shell /usr/sbin/nologin app

# Manifests for the dependency install
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/backend/package.json ./packages/backend/
COPY packages/shared/package.json ./packages/shared/
COPY packages/frontend/package.json ./packages/frontend/

# Production dependencies only: drizzle-kit (migrations) is in the backend dependencies,
# create-database runs from dist, so tsx and other devDependencies are not needed
RUN pnpm install --frozen-lockfile --prod --filter backend...

ENV NODE_ENV=production \
    APP_ENV=production \
    SERVE_STATIC=true

# The backend and shared builds
COPY --from=builder /app/packages/backend/dist ./packages/backend/dist
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist

# public (the frontend build). public-test (pages for APP_ENV=manual-test) stays out of the
# image: it is a local development mode (feat-207, I-5).
COPY --from=builder /app/packages/backend/public ./packages/backend/public

# drizzle-kit config
COPY --from=builder /app/packages/backend/drizzle.config.ts ./packages/backend/drizzle.config.ts
# drizzle.config.ts reads DB settings from this module (shared with the app and db:create)
COPY --from=builder /app/packages/backend/src/config/database.ts ./packages/backend/src/config/database.ts
# Drizzle migrations
COPY --from=builder /app/packages/backend/src/drizzle/migrations ./packages/backend/src/drizzle/migrations

# The support knowledge base
COPY --from=builder /app/docs/support-knowledge-base ./docs/support-knowledge-base

EXPOSE 3000

WORKDIR /app/packages/backend

# The app files belong to root and are read-only; the process runs as app.
USER app

# Readiness through /api/ready: 200 only when PostgreSQL and Redis answer.
# The body is checked, not only the status: with SERVE_STATIC an unknown path returns
# index.html with 200 (SPA fallback). With another PORT or API_PATH_PREFIX, override
# the check at run time (--health-cmd), see documentation/backend/deployment.md.
# /api/ping stays the liveness check with no dependencies.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD curl -fsS "http://127.0.0.1:${PORT:-3000}/api/ready" | grep -q '"status":"ok"' || exit 1

# PID 1 is Node, so SIGTERM from `docker stop` reaches stopGracefully.
# Migrations do not run on start (code-issues item 30): they are separate one-shot
# runs of the same image before the rollout:
#   docker run --rm --env-file .env <image> pnpm db:create:prod
#   docker run --rm --env-file .env <image> pnpm db:migrate
CMD ["node", "dist/index.js"]
