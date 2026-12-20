---
sidebar:
    group: backend
    order: 280
---

# Deployment

This page describes how to build the application for production, what the [`Dockerfile`](https://github.com/Blazheiko/vibe-template/blob/main/Dockerfile) contains and what conditions are required at startup. Environment variables are described in detail on the [Configuration](/en/backend/configuration) page, and security on the [Security](/en/backend/security) page. Here they are only mentioned.

A step-by-step deploy to a Hetzner server with Dokploy (`docker-compose-prod.yml`, the databases as Database services, domains and TLS in Traefik) is in [Deploying to Hetzner with Dokploy](/en/guide/deployment-dokploy).

## Build

The root script `pnpm build` runs `pnpm -r build` ([`package.json`](https://github.com/Blazheiko/vibe-template/blob/main/package.json)). pnpm orders packages by workspace dependencies, so `shared` is built first. The `Dockerfile` sets the order explicitly: `shared` → `frontend` → `backend`.

- **backend**: `tsc --build` ([`packages/backend/package.json`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/package.json)) compiles `src/` into `dist/` (`outDir`/`rootDir` in [`tsconfig.json`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/tsconfig.json)). At runtime the aliases `#app/*`, `#config/*`, `#vendor/*`, `#database/*`, `#drizzle/*` and `#logger` are resolved through the `imports` field in `package.json` and point to `./dist/...`, so `node dist/index.js` (`pnpm start`) works without `tsx`.
- **frontend**: `build` runs the type check, `vite build` and a separate service worker build (`vite.sw.config.ts`), see [`packages/frontend/package.json`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/package.json). The result goes to `packages/frontend/dist`.
- There is no separate copy-static script. The frontend is copied into `packages/backend/public` by the `Dockerfile` itself (`cp -r packages/frontend/dist packages/backend/public`).

### How the frontend is served

The backend serves static files only with `SERVE_STATIC=true` ([`config/app.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/app.ts), default `false`). Then [`static-server.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/static-server.ts) caches the `./public` directory relative to `process.cwd()` in memory at startup. `/` serves `index.html`. The alternative is to serve `frontend/dist` from separate hosting or a CDN (`CDN_URL`, see [Routing and CDN](/en/backend/configuration#routing-and-cdn)).

::: warning
The `Dockerfile` copies the frontend into `public` and sets `SERVE_STATIC=true` and `APP_ENV=production`, so the container serves the frontend without any extra variables. If the frontend is served by a proxy or CDN, override with `-e SERVE_STATIC=false`. When `SERVE_STATIC=true` but there is no `public` directory, the server prints a warning and starts without static files ([`static-server.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/static-server.ts)). `.env.optional.example` has `SERVE_STATIC=false`, because in dev the frontend is served by Vite.
:::

### Landing page

The template's public page ([`packages/landing`](/en/landing/)) is a separate static site on its own origin, for example `https://example.com` next to the app on `https://app.example.com`. Its image is built separately ([`packages/landing/Dockerfile`](https://github.com/Blazheiko/vibe-template/blob/main/packages/landing/Dockerfile), nginx on `8080`), and the addresses are compiled in at build time (`LANDING_APP_URL`, `LANDING_SITE_URL`, strict by default). The backend does not serve the landing and does not read `LANDING_URL`. Details and checking a deployed site: [Landing page → Docker image](/en/landing/#docker-image).

### CSP when a proxy serves the frontend

With `SERVE_STATIC=true` the backend sets the CSP on HTML itself (see [Content-Security-Policy](/en/backend/security#content-security-policy)). If HTML is served by nginx or a CDN, the document policy has to be set there, with the same exception for the service worker:

```nginx
location = /service-worker.js {
    # a CSP on the response with the worker script would apply to the worker itself
    add_header Cache-Control "no-cache";
}

location / {
    try_files $uri /index.html;
    add_header Content-Security-Policy "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; style-src-elem 'self' 'unsafe-inline'; img-src 'self' data: blob: https://cdn.example.com; font-src 'self' data:; connect-src 'self' https://api.example.com wss://api.example.com; upgrade-insecure-requests" always;
}
```

The values can be taken from the backend's response: `curl -sS -D - -o /dev/null https://<backend>/` with `SERVE_STATIC=true`.

### Local production-like run

`pnpm prod:local` ([`scripts/prod-local.sh`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/prod-local.sh)) builds `shared`, the frontend (with `VITE_BASE_URL=http://localhost:<PORT>`, without Sentry) and the backend, copies `frontend/dist` into `backend/public` like the `Dockerfile` does, and starts the backend with `SERVE_STATIC=true`. It needs PostgreSQL and Redis from `packages/backend/.env`. Since this is plain http, the script sets `APP_ENV=local` and `APP_IS_PRODUCTION=false` (otherwise `getWsUrl()` would produce `wss://`, and `upgrade-insecure-requests` would break all requests). `PROD_LOCAL_SKIP_BUILD=true` skips the build. When neither the environment nor `packages/backend/.env` sets `QUEUE_PAYLOAD_KEYS` or `QUEUE_DEDUPE_KEY`, the script supplies throwaway keys for this run: encrypted jobs left `pending` cannot be read by the next run with other keys.

The same image that goes to production can be run locally in [docker-compose.yml](https://github.com/Blazheiko/vibe-template/blob/main/docker-compose.yml) together with PostgreSQL, Redis, S3 and Mailpit: `pnpm app:build` builds `vibe-template:local` ([`scripts/docker-build.sh`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/docker-build.sh)), `pnpm app:up` starts the one-shot `migrate` service (`db:create:prod`, `db:migrate`) and then `app`. This is exactly the scheme with `depends_on: condition: service_completed_successfully` below. Details and the list of variables that compose overrides: [Quick start](/en/guide/services#the-whole-app-in-docker-compose).

## Dockerfile

```mermaid
flowchart LR
  A[builder: ubuntu 24.04 + Node 24 + pnpm 9.15.0] -->|dist, public, migrations| B[production: ubuntu 24.04 + prod deps]
  M[one-shot: db:create:prod, db:migrate] -.->|before rollout| C
  B --> C[USER app, CMD node dist/index.js, HEALTHCHECK /api/ready]
```

**The `builder` stage**

1. The `ubuntu:24.04` image, pinned by digest (`ubuntu:24.04@sha256:…`); Dependabot updates the digest. Node.js 24 is installed from the NodeSource apt repository, which the [`Dockerfile`](https://github.com/Blazheiko/vibe-template/blob/main/Dockerfile) adds itself: the signing key is downloaded and checked against the `NODESOURCE_ASC_SHA256` hash, and apt checks the packages against that key. The `setup_24.x` script is not run through `curl | bash`. When NodeSource replaces the key, the build stops at the hash check: compare the new key with their announcement and update the value. pnpm `9.15.0` is enabled via corepack.
2. First only `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` and the `package.json` files of the three packages are copied, then `pnpm install --frozen-lockfile` runs. This way the dependency layer is cached.
3. `COPY . .` copies the project without what [`.dockerignore`](https://github.com/Blazheiko/vibe-template/blob/main/.dockerignore) excludes: `.git`, `node_modules`, `dist`, `coverage`, test reports, the VitePress cache and all `.env`/`.env.*` except `.env.example`. So local secrets end up neither in the build context nor in the builder stage layers, and the local `packages/frontend/.env` is not baked into the frontend bundle — Vite sees only `VITE_SENTRY_*` from the build arguments.
4. The `API_PATH_PREFIX`, `VITE_BASE_URL` and `VITE_SENTRY_*` build arguments (DSN, ENABLED, ENVIRONMENT, RELEASE, sample rates) become `ENV`, because Vite bakes them into the bundle at build time. The Vite config derives `VITE_API_PATH_PREFIX` from `API_PATH_PREFIX` itself ([one source](/en/backend/configuration#one-source-for-the-api-address-and-prefix)).
5. `shared`, `frontend` and `backend` are built, after which `frontend/dist` is copied into `backend/public`.
6. Only what runs is kept in `shared/dist` and `backend/dist`: the `.d.ts`, `.map` and `.tsbuildinfo` files are deleted by name (Node resolves `shared` through the `import` condition of its `exports`, and nothing reads source maps: Node starts without `--enable-source-maps` and no source maps are uploaded to Sentry). The build then fails if any file other than `.js` remains there.

**The `production` stage**

1. `ubuntu:24.04` by the same digest + Node 24 (the same way as in `builder`) + pnpm again. `COREPACK_HOME=/opt/corepack` (readable by everyone), so that the `app` user runs the already prepared pnpm without a network. A system user `app` (uid < 1000) is created with the home directory `/home/app` — pnpm needs it for one-shot runs.
2. `pnpm install --frozen-lockfile --prod --filter backend...` installs only the production dependencies of the backend and its workspace dependencies. `drizzle-kit` is in the backend's `dependencies`, so it ends up in the image.
3. `ENV NODE_ENV=production`.
4. From `builder` the following are copied: `packages/backend/dist`, `packages/shared/dist`, `packages/backend/public`, `drizzle.config.ts` together with `src/config/database.ts`, `src/drizzle/migrations` and `docs/support-knowledge-base` (read by [`knowledge-base-init-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/knowledge-base-init-service.ts)).
5. `EXPOSE 3000`, `WORKDIR /app/packages/backend`, `USER app`. The application files belong to root and are read-only: at runtime the application writes nothing to disk.
6. `HEALTHCHECK` (interval 30 s, timeout 5 s, start-period 20 s, retries 3): `curl -fsS http://127.0.0.1:${PORT:-3000}/api/ready | grep -q '"status":"ok"'` — readiness: the container is `healthy` only when PostgreSQL and Redis respond (see [Observability](/en/backend/observability#health-check)). The body is checked, not just the code: with `SERVE_STATIC=true` any unknown path returns `index.html` with status 200 (SPA fallback), so a status-only check would pass even with a wrong path.
7. `CMD ["node", "dist/index.js"]` — PID 1 is Node, so `SIGTERM` from `docker stop` reaches `stopGracefully`. Migrations are **not** run at startup.

What the image does not contain:

- `.env` is not copied into the production stage. Configuration is passed via `-e`/`--env-file`. `dotenv/config` in [`index.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/index.ts) simply will not find the file.
- There are no `src/` sources (except migrations), devDependencies or `tsx` either.

### Commands

```sh
docker build -t vibe-template .
# with Sentry for the frontend:
docker build -t vibe-template --build-arg VITE_SENTRY_DSN=<dsn> --build-arg VITE_SENTRY_ENABLED=true .

# once before rolling out a new version (the same image, without -p):
docker run --rm --env-file ./production.env vibe-template pnpm db:create:prod
docker run --rm --env-file ./production.env vibe-template pnpm db:migrate

docker run -d -p 3000:3000 --env-file ./production.env vibe-template
```

::: warning Startup change (feat-019)
Before feat-019 the container ran `db:create:prod` and `db:migrate` itself on every start. Now these are separate one-shot runs: if you skip them, the new version starts on the old schema. In Kubernetes this is an init container or a `Job` before rollout, in Compose a separate service with `restart: "no"` that the application depends on (`depends_on: condition: service_completed_successfully`).
:::

**A different `API_PATH_PREFIX`: the prefix has to be set at build time too.** The API prefix is compiled into the SPA at build time (from `API_PATH_PREFIX` of the builder stage), while the server reads its own `API_PATH_PREFIX` at startup. An image built without the build-arg contains a SPA with the `api` prefix; started with `API_PATH_PREFIX=v1`, the SPA's calls do not reach the API (a `GET` gets `index.html`, anything else `404`). So the prefix is passed twice:

```sh
docker build -t vibe-template --build-arg API_PATH_PREFIX=v1 .
docker run -d -e API_PATH_PREFIX=v1 --env-file ./production.env vibe-template
```

The same goes for `VITE_BASE_URL` (an API on another origin): the [Dockerfile](https://github.com/Blazheiko/vibe-template/blob/main/Dockerfile) takes it as a build-arg. Whether to offer a phone the SPA learns from the backend (`GET /auth/methods`, feat-351), not from the build. The local `pnpm app:build` ([docker-build.sh](https://github.com/Blazheiko/vibe-template/blob/main/scripts/docker-build.sh)) takes the prefix from `API_PATH_PREFIX` in `packages/backend/.env` (or from the environment variable), that is from the same file the container reads at startup. In compose, `app` and `migrate` get `API_PATH_PREFIX` in the same order: from the shell, else from `packages/backend/.env` (which `pnpm app:up` passes as `--env-file`), else `api`. So `API_PATH_PREFIX=v1 pnpm app:build && API_PATH_PREFIX=v1 pnpm app:up` gives the SPA and the server `/v1`, and the healthcheck of the `app` service asks for `/v1/ready`. `make verify-compose` (part of `make check`) checks this through `docker compose config`. Compose puts the value into the healthcheck as is, without normalization, so write the prefix without slashes (`v1`, not `/v1/`).

The frontend build puts a `build-meta.json` file next to `index.html` with the prefix the SPA was built for (and `buildTimestamp`, the release mark the service worker build reuses). At startup with `SERVE_STATIC=true` the server compares it with `API_PATH_PREFIX` ([static-build-meta.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/static-build-meta.ts)) and, on a mismatch, logs an error with the fields `builtFor` and `served`; the server still starts. When the file is missing (static files from another source), the check says nothing.

**Healthcheck with a different `PORT` or `API_PATH_PREFIX`.** The built-in check knows only `PORT` and the `api` prefix. For a different prefix, override it at startup, otherwise the container becomes `unhealthy`:

```sh
docker run -d -e API_PATH_PREFIX=v1 \
  --health-cmd "curl -fsS http://127.0.0.1:3000/v1/ready | grep -q '\"status\":\"ok\"' || exit 1" \
  --env-file ./production.env vibe-template
```

The healthcheck hits `/api/ready` (readiness): when the DB or Redis is unavailable the container becomes `unhealthy`. Docker does not restart the container itself; an orchestrator that respects health will take it out of load balancing. Liveness without dependencies is `/api/ping`.

`production.env` is your file with variables per the [Configuration](/en/backend/configuration) page (the secrets in it are only yours, they are not in the repository). Host and port are set via `HOST` (default `0.0.0.0`) and `PORT` (default `3000`).

### Verification (2026-10-24, feat-019)

macOS, Docker Desktop, `docker build --no-cache`:

|               | Before   | After    |
| ------------- | -------- | -------- |
| Build context | 83.45 MB | 124.7 kB |
| Build time    | 337 s    | 172 s    |
| Image size    | 813 MB   | 813 MB   |

- Secrets: the canary marker in the root `.env` and `packages/shared/.env` was found neither in the builder stage (`grep -r` over the whole filesystem), nor in any layer of the final image (`docker save` + `grep`), nor in `docker history`; there are no `.env` files in the images. A positive control with the same commands finds `.env.example` in the builder stage and `stopGracefully` in the layers.
- One-shot `pnpm db:create:prod` and `pnpm db:migrate` as the `app` user on a clean PostgreSQL with pgvector — successful; there are no migrations in the log at application startup.
- `id -u` in the container is `999` (`app`); PID 1 is Node; `healthy` by default; with `API_PATH_PREFIX=v1` the container works but becomes `unhealthy`, and with an overridden `--health-cmd` it is `healthy`.
- `docker stop -t 10` — the log shows `stop SIGTERM` and `server stop type: SIGTERM`, stop in 1 s, exit code 0.

## Runtime

- **Variables**: the full list is on the [Configuration](/en/backend/configuration) page; for production-like mode (`APP_IS_PRODUCTION` or `APP_ENV`/`NODE_ENV` with the value `production`/`prod`) see [Production-like mode](/en/backend/configuration#production-like-mode). The image sets `NODE_ENV=production` and `APP_ENV=production`, that is, the production-like mode. The CSP ([`config/csp.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/csp.ts)) and the `wss://` scheme of the WebSocket address ([`config/ws-url.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/ws-url.ts)) read `isProductionLike`; `secure` on cookies ([`config/app.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/app.ts)) is on in the production-like mode or with any `APP_ENV` other than `local`. For a staging environment set `APP_ENV=staging` together with `APP_IS_PRODUCTION=true`: the mode stays production-like (`wss://`, strict CSP, `Secure` cookies), and the name `staging` reaches the Sentry environment.
- **TLS and proxy**: the server listens on HTTP (`server.listen(host, port)` in [`server.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/server.ts)), so TLS is terminated on a reverse proxy. Behind a proxy `TRUST_PROXY=true` and `TRUSTED_PROXY_CIDRS` are needed, see [Trust proxy](/en/backend/security#trust-proxy-and-ip-detection).
- **Unix socket**: if `APP_UNIX_PATH` is set and non-empty, the server calls `listen_unix` instead of TCP, and `HOST`/`PORT` are then ignored. An empty `APP_UNIX_PATH=` (as in `.env.optional.example`) means TCP on `HOST:PORT`. The socket path is limited by the OS (`sun_path`): up to 103 bytes on macOS, up to 107 on Linux. A longer path stops startup with the error `Invalid app configuration: APP_UNIX_PATH is … bytes`: uWS crashes on it in native code without a single line in the log. If `listen` / `listen_unix` fails (port busy, directory missing, no permissions), startup ends with `Failed to listen on …` and exit code 1, rather than leaving a process that serves nothing (feat-112). Behind nginx on a unix socket set `TRUST_UNIX_SOCKET_PROXY=true`: there is no peer address on the socket, so without the flag all clients are `unknown` with a shared limit budget, and with it the IP is taken from `X-Forwarded-For` / `X-Real-IP`, which nginx sets.
- **Graceful shutdown**: [`index.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/index.ts) handles `SIGINT`, `SIGHUP`, `SIGTERM` and `uncaughtException`. The order is [`vendor/start/shutdown.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/shutdown.ts). `stopGracefully` first pauses the [queue](/en/backend/queue#stopping) worker (it takes no new job), stops the [scheduler](#background-jobs), then closes the listen socket (new connections are not accepted; a new request on an already open keep-alive connection gets `503` and the connection closed), then closes all WebSocket connections with code `4201` and revokes their tokens in parallel: a Redis failure is only logged and does not stop the rest of the shutdown (feat-112). An upgrade that was still waiting for token verification then gets `503` instead of opening a socket; shutdown waits up to 3 s for the `user_online` disconnect records that the just-closed sockets started, so that `pool.end()` does not cut them off (feat-138). Before that it waits up to `SHUTDOWN_HTTP_DRAIN_MS` (5 s) for the HTTP requests already running, then up to 5 s for the running [queue](/en/backend/queue#stopping) jobs (the reap returns the unfinished ones). An uncaught exception waits for neither and exits with 1. Then it does a Sentry `flush` (2 s), closes the PostgreSQL pool and Redis, and then calls `process.exit(0)`. In a container PID 1 is Node (`CMD` in exec form), so `docker stop` ends via `stopGracefully` with code 0.
- **Sentry**: the backend reads `SENTRY_DSN`, `SENTRY_ENVIRONMENT`, `SENTRY_RELEASE` and so on at runtime ([`config/sentry.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/sentry.ts)). The frontend needs `VITE_SENTRY_*` as `--build-arg` at build time.

### Rate limit at the edge

The backend's local limits (L1, routes, level-1 upgrade, WS messages) live in the memory of each process and protect the process itself; with N instances their budget is N×. Sensitive actions (login, registration, SMS, password reset) and the level-2 upgrade are restricted by a shared budget in Redis, see [Request rate limiting](/en/backend/security#rate-limiting). A limit on the reverse proxy is an optional extra layer at the entrance, not a replacement for a missing feature. An example for nginx with the default paths (`API_PATH_PREFIX=api`):

```nginx
limit_req_zone  $binary_remote_addr zone=api:10m rate=10r/s;
limit_req_zone  $binary_remote_addr zone=ws_upgrade:10m rate=1r/s;
limit_conn_zone $binary_remote_addr zone=ws_conn:10m;

# By default nginx replies 503; the client needs 429.
limit_req_status  429;
limit_conn_status 429;

location /api/websocket {
    limit_req  zone=ws_upgrade burst=20 nodelay;
    limit_conn ws_conn 20;
    proxy_pass http://backend;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    # Any proxy_set_header here cancels inherited ones: repeat the forwarding headers.
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Real-IP       $remote_addr;
}

location /api/ {
    limit_req zone=api burst=50 nodelay;
    proxy_pass http://backend;
    # uWebSockets.js answers 505 to HTTP/1.0, nginx's default for upstreams.
    proxy_http_version 1.1;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Real-IP       $remote_addr;
}
```

A `limit_req_zone` zone is shared only within one nginx. If there are several independent edge nodes, each counts its own quota. Details in the [nginx documentation](https://nginx.org/en/docs/http/ngx_http_limit_req_module.html). For the backend to see the client's real IP, `TRUST_PROXY=true` and `TRUSTED_PROXY_CIDRS` are needed.

::: danger Overwrite the forwarding headers
Without `proxy_set_header` nginx forwards the client's `X-Forwarded-For` as is. The backend trusts nginx and takes the rightmost untrusted IP from the chain, that is, the value the client wrote itself. By rotating a forged `X-Forwarded-For` you can bypass all per-IP limits of the backend, including the login limit. The nginx edge limit stays in force.

- If nginx is the first node that accepts the client, the simplest option is to set `X-Forwarded-For $remote_addr` and `X-Real-IP $remote_addr`, as in the example. `$proxy_add_x_forwarded_for` is also safe: it appends the real IP on the right, and `getIP()` walks the chain from right to left and skips only trusted proxies, so the client's forged prefix is ignored. But for this every trusted proxy must append to the chain correctly, and `TRUSTED_PROXY_CIDRS` must exactly match the addresses of these proxies.
- `proxy_set_header` is inherited from the parent level only when the `location` has no `proxy_set_header` of its own ([nginx documentation](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_set_header)). That is why in the WS block, where `Upgrade` and `Connection` are set, the forwarding headers must be repeated.
- If there is another trusted load balancer in front of nginx, use `$proxy_add_x_forwarded_for` and add the balancer's address to `TRUSTED_PROXY_CIDRS`. Or `set_real_ip_from` + `real_ip_header` in nginx.
  :::

Check: with a low backend limit, send several requests, each with a different forged `X-Forwarded-For`. The quota should run out just as it does without the header:

```sh
for i in 1 2 3 4 5 6; do
  curl -s -o /dev/null -w '%{http_code}\n' -H "X-Forwarded-For: 203.0.113.$i" https://<host>/api/main/init
done
```

## Database in production

- `pnpm db:create:prod` (`node dist/scripts/create-database.js`) only creates the DB. `db:migrate` installs the `vector` extension (the `support` module's migration), so PostgreSQL must include pgvector and the `PGSQL_USER` role must be allowed to install it, or the DB administrator runs `CREATE EXTENSION vector` beforehand; otherwise the migration stops with a hint. The image of the Database service (Dokploy) is `POSTGRES_IMAGE` of `packages/backend/.env.example`. What this requirement is and how to meet it on managed PostgreSQL, see [Database → pgvector](/en/backend/database#pgvector).
- `pnpm db:migrate` (`drizzle-kit migrate`) works in the image because it contains `drizzle-kit`, `drizzle.config.ts`, `src/config/database.ts` and `src/drizzle/migrations`. The application, `db:create:prod` and `db:migrate` take `PGSQL_*` with the same defaults; in production still set them explicitly.
- Migrations are a separate one-shot run of the image before rollout (see [Commands](#commands)); application replicas do not run them, so there is no race between replicas.

::: warning Migrations are not backward compatible
The template has no deployments of its own and keeps no compatibility layers: a migration may drop what the previous version of the server still reads, and the API may refuse what a tab of the previous frontend still sends. Running migrations before the old instances are stopped is safe only when the release says so. A release that is not:

- **feat-236** (the former `20261120170831_notification_center`, now in `…_init`; before feat-407: since then the `push` module migration makes `push_subscriptions` without the column) drops `push_subscriptions.notification_types`. An old instance still selects that column, so its push subscription routes and its push sends fail until it is replaced. A tab of the old frontend still sends `notificationTypes` when it subscribes to push and gets a `422` from the new server until it is reloaded (the service worker update banner offers it).

If you run the template with traffic, stop the old instances (or put them out of the load balancer) before the migration of such a release, or split it into two releases of your own: the code that no longer reads the column first, the migration after.
:::

## Background jobs

The [scheduler](/en/backend/scheduler) runs inside the `app` process; it has no container of its own.

- **Replicas.** Jobs may run on every replica: the Redis lease (`sched:lease:<job>`) keeps a job from running twice at the same time. To have only one replica run the jobs, set `SCHEDULER_ENABLED=false` on the others. `SCHEDULER_DISABLED_JOBS` turns off a single job.
- **Redis with `maxmemory-policy noeviction`.** Under a `volatile-*` or `allkeys-*` policy Redis may evict a lease key, and two copies of a job overlap. It is the default in the `redis:7` of [docker-compose.yml](https://github.com/Blazheiko/vibe-template/blob/main/docker-compose.yml); check it on a managed Redis (`CONFIG GET maxmemory-policy`).
- **Stopping.** `stopHandler` stops the scheduler first (it aborts the job in flight and waits up to 5 s, `outcome: shutdown`), then the server. With the waits for the HTTP requests (up to 5 s, `SHUTDOWN_HTTP_DRAIN_MS`), the queue jobs (up to 5 s), `user_online` (up to 3 s) and the Sentry `flush` (2 s) the shutdown can take more than 10 s, which is how long Docker waits by default before `SIGKILL`. So the `app` service of [docker-compose-prod.yml](https://github.com/Blazheiko/vibe-template/blob/main/docker-compose-prod.yml) and [docker-compose.yml](https://github.com/Blazheiko/vibe-template/blob/main/docker-compose.yml) has `stop_grace_period: 25s`; on another platform give it at least as much.
- **Manual run in the container.** `docker compose exec app node dist/scripts/run-job.js <name> [--dry-run]`. The script takes the same lease as the schedule; exit code `75` means the job is running elsewhere right now. See [Manual run](/en/backend/scheduler#manual-run).

## Redis and S3

- Redis is required: sessions are stored in it, and during shutdown the application closes the connection to it. See [Redis](/en/backend/database#redis) and [Configuration → Redis](/en/backend/configuration#redis).
- [`corsS3.xml`](https://github.com/Blazheiko/vibe-template/blob/main/corsS3.xml) in the root is the CORS configuration of the S3/MinIO bucket: only `GET`/`HEAD` from the application's origin (placeholder `https://app.example.com`). Files are uploaded and deleted by the backend, so the browser does not need write access to the bucket. It is applied manually to the bucket, the code does not read it. For several environments see [`corsS3.prod.example.xml`](https://github.com/Blazheiko/vibe-template/blob/main/corsS3.prod.example.xml).

## CI/CD

There are nine workflows in `.github/workflows`. A PR to `dev` runs no CI (it is merged on local checks); the checks run on PRs to `main`, on pushes to `main`, on a schedule and on demand:

- [`ci.yml`](https://github.com/Blazheiko/vibe-template/blob/main/.github/workflows/ci.yml) — on PRs to `main`, pushes to `main` and on demand: the `quality` job (`make check-static` and the unit tests, backend, frontend and shared with coverage), `e2e` (Playwright in Chromium) and `e2e-live` (the SPA against the real backend, PostgreSQL and Redis, the `live` suite).
- [`e2e-extra.yml`](https://github.com/Blazheiko/vibe-template/blob/main/.github/workflows/e2e-extra.yml) — the Playwright suites too long for the required jobs: on the production build served by the backend, `test:e2e:security` (CSRF and the service worker), `test:e2e:csp` (the CSP in enforce and report-only modes), `test:e2e:stale-build` (a deploy under an open tab) and `test:e2e:live live-passkey` / `live-prefix`; and `test:e2e:browsers` (Firefox, WebKit, Mobile Safari) and `test:e2e:sentry` (the sentry module); on PRs to `main` that change the frontend, `shared`, the backend or `scripts/`, nightly and on demand. Not a required check.
- [`pg-tests.yml`](https://github.com/Blazheiko/vibe-template/blob/main/.github/workflows/pg-tests.yml) — the `*.pg.test.ts` integration tests against PostgreSQL with the `POSTGRES_IMAGE` image, and against stock `postgres:16` for the `support` module's pgvector check (`pnpm --filter backend test:pg`) on PRs to `main` and pushes to `main`, when the backend or `shared` changes.
- [`redis-tests.yml`](https://github.com/Blazheiko/vibe-template/blob/main/.github/workflows/redis-tests.yml) — the `*.redis.test.ts` integration tests against Redis (`pnpm --filter backend test:redis`), on the same paths.
- [`docker-images.yml`](https://github.com/Blazheiko/vibe-template/blob/main/.github/workflows/docker-images.yml) — builds both production images without publishing them: the app (`Dockerfile`, with the arguments of `scripts/docker-build.sh`: the `api` prefix, no Sentry) and the landing (`packages/landing/Dockerfile` in strict mode); checks that the app image has `dist/index.js` and `public/index.html` and that the landing's `index.html` links to the app address. It catches a broken image build that the other checks do not see (for example a file the build reads but the `Dockerfile` does not copy). On PRs to `main` and pushes to `main` that change `packages/`, the Dockerfiles, `.dockerignore`, `scripts/eslint-rules/`, the support knowledge base or the manifests, and on demand.
- [`docs.yml`](https://github.com/Blazheiko/vibe-template/blob/main/.github/workflows/docs.yml) — builds this documentation site on PRs to `main` and deploys it after a push to `main`.
- [`postgres-image.yml`](https://github.com/Blazheiko/vibe-template/blob/main/.github/workflows/postgres-image.yml) — a helper (`workflow_call`): reads `POSTGRES_IMAGE` from `packages/backend/.env.example` for the PostgreSQL service of `ci.yml`, `pg-tests.yml` and `e2e-extra.yml`, so CI runs the same image as `docker-compose.yml` locally. It never runs on its own.
- [`profiles.yml`](https://github.com/Blazheiko/vibe-template/blob/main/.github/workflows/profiles.yml) — nightly and on demand, template-only (`new-project` leaves it out of projects): projects made by `make new-project PROFILE=base` and `PROFILE=full` run end to end (`make check`, PostgreSQL of the project's `POSTGRES_IMAGE`, migrations, demo seed, start and sign-in of the demo admin with MFA, the routes of each module: 200 in a project that has it, 404 in one that lacks it (a module without routes: what it puts into the build of the project, there or not), the `ai` prompts read at start, `test-pg` / `test-redis`, landing, names), and `template:add` in a base project (`requires`, the pgvector matrix of an external database, schema equal to a `full` project). Steps: [`.github/scripts/profiles.sh`](https://github.com/Blazheiko/vibe-template/blob/main/.github/scripts/profiles.sh); the workflow lists no module (the routes probed per module are in [`.github/scripts/profile-sign-in.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/.github/scripts/profile-sign-in.mjs)).
- [`audit.yml`](https://github.com/Blazheiko/vibe-template/blob/main/.github/workflows/audit.yml) — once a week and on demand: `pnpm audit --prod` prints the full report and fails on a high or critical advisory. It reads only `pnpm-lock.yaml` and installs no dependencies.

**Dependencies.** [`dependabot.yml`](https://github.com/Blazheiko/vibe-template/blob/main/.github/dependabot.yml) updates GitHub Actions (pinned to SHAs), the base image digest in the `Dockerfile` (`docker`), and opens PRs only for vulnerable npm packages (`npm` with `open-pull-requests-limit: 0`; "Dependabot security updates" must be enabled in the repository settings). `pnpm.onlyBuiltDependencies` in the root [`package.json`](https://github.com/Blazheiko/vibe-template/blob/main/package.json) allows lifecycle scripts only for `esbuild`: pnpm does not run the `postinstall` of any other dependency. If a new dependency needs a build at install time, add it to this list deliberately.

::: warning
There is no workflow that publishes the Docker image or deploys the application: `docker-images.yml` only checks that the images build. The image is built and published manually.
:::

## Checklist

- [ ] PostgreSQL with pgvector is available, all `PGSQL_*` are set explicitly.
- [ ] Redis is available.
- [ ] `pnpm db:create:prod` and `pnpm db:migrate` were run as a one-shot image run before rollout.
- [ ] The healthcheck matches your `PORT` / `API_PATH_PREFIX`.
- [ ] `CSRF_ALLOWED_ORIGINS` with the frontend origin: the image sets `APP_ENV=production`, and without this variable the server does not start ([CSRF](/en/backend/security#csrf)).
- [ ] `APP_ENV=production`, `APP_KEY` and the remaining items from the [security checklist](/en/backend/security#production-checklist).
- [ ] MFA: `MFA_ENCRYPTION_KEYS` (generated in a checkout of the repository with `pnpm --filter backend mfa:keys` or in a container of the image with `node dist/scripts/mfa-keys.js`, kept in the environment's secrets; [encryption keys](/en/backend/mfa#encryption-keys)), `WEBAUTHN_RP_ID` and `WEBAUTHN_ORIGINS` are set (the RP ID never changes after the launch); staff have a second factor; `MFA_STAFF_FACTOR=passkey` is recommended, in the [switching order](/en/backend/mfa#staff).
- [ ] Queue: `QUEUE_PAYLOAD_KEYS` and `QUEUE_DEDUPE_KEY` are set (without them `docker-compose-prod.yml` refuses to start and the server fails at start); generated in a checkout with `pnpm --filter backend queue:keys`, in a container of the image with `node dist/scripts/queue-keys.js`, or with the `openssl` lines of `.env.prod.example`, kept in the environment's secrets. Losing `QUEUE_PAYLOAD_KEYS` makes the encrypted jobs still pending unreadable ([queue keys](/en/backend/queue#keys)); the `…_queue_jobs` migration (the `jobs` table) is applied.
- [ ] TLS on the proxy, `TRUST_PROXY` and `TRUSTED_PROXY_CIDRS` configured (on a unix socket — `TRUST_UNIX_SOCKET_PROXY=true`).
- [ ] It is decided who serves the frontend: `SERVE_STATIC=true` or separate hosting/CDN.
- [ ] `VITE_SENTRY_*` passed as build-args, `SENTRY_*` as runtime env.
- [ ] If `API_PATH_PREFIX` is not `api`: the image was built with `--build-arg API_PATH_PREFIX=<the same prefix>`, and the startup log has no error about a SPA built for another prefix.
- [ ] The bucket CORS ([`corsS3.xml`](https://github.com/Blazheiko/vibe-template/blob/main/corsS3.xml)) is restricted to your domain.
