---
sidebar:
    group: guide
    order: 17
---

# Services and Docker Compose

The [quick start](/en/guide/getting-started) runs `make first-run`, which starts PostgreSQL and Redis for you. This page explains what those services are, how to run the whole app in containers, and which optional integrations you can set up later.

## Services via Docker Compose

[docker-compose.yml](https://github.com/Blazheiko/vibe-template/blob/main/docker-compose.yml) in the root starts everything the backend talks to locally. The backend and frontend themselves run on the host via `pnpm dev`. How to run the app in containers too is described below: [The whole app in Docker Compose](#the-whole-app-in-docker-compose).

| Service  | Image                                       | Port on `127.0.0.1`                          | Purpose                                                    |
| -------- | ------------------------------------------- | -------------------------------------------- | ---------------------------------------------------------- |
| postgres | `POSTGRES_IMAGE` (`postgres:16` for `base`) | `PGSQL_PORT` (5432)                          | Database                                                   |
| redis    | `redis:7-alpine`                            | `REDIS_PORT` (6379)                          | sessions, WebSocket, throttling                            |
| s3       | `chrislusf/seaweedfs:4.50`                  | `S3_HOST_PORT` (8333)                        | S3-compatible storage: avatars, knowledge base screenshots |
| mailpit  | `axllent/mailpit:v1.31.1`                   | `SMTP_PORT` (1025), `MAILPIT_UI_PORT` (8025) | catches all emails, web interface `http://localhost:8025`  |

For manual setup, start the services and leave them running.

```bash
make services-up
```

When you finish working, run `make services-down` to stop the services. Docker keeps the data.

Compose reads credentials and ports from `packages/backend/.env`, that is, from the same `PGSQL_*`, `REDIS_*` and `S3_*` that the backend uses, so both sides always match. Unset values take the defaults from `.env.example`: `postgres`/`postgres`, Redis without a password. If `REDIS_PASSWORD` is set, Redis starts with `requirepass`. `services:up` waits until all containers are `healthy`. Ports are opened only on `127.0.0.1`: these are development credentials, not meant for a shared network.

If a port is already taken (for example by a local PostgreSQL from Homebrew), `services-up` will fail with `bind: address already in use`. `make doctor` shows in advance which process holds the port. You can use a local PostgreSQL with pgvector instead of the container: `make services-up ARGS="redis s3 mailpit"` (`pnpm services:up redis s3 mailpit`). Details: [make commands → Busy ports](/en/reference/make#busy-ports-and-your-own-postgresql).

PostgreSQL and Redis work without extra variables. To enable file uploads and mail, add this to `.env`:

```dotenv
# S3 (SeaweedFS): the bucket is created on startup, the keys are whatever you choose
S3_ACCESS_KEY_ID=devaccesskey
S3_SECRET_ACCESS_KEY=devsecretkey
S3_BUCKET=acme
S3_ENDPOINT=http://127.0.0.1:8333
S3_REGION=us-east-1
CDN_URL=http://127.0.0.1:8333/acme

# mail goes to Mailpit
SMTP_ENABLED=true
SMTP_HOST=127.0.0.1
SMTP_PORT=1025
SMTP_REQUIRE_TLS=false
SMTP_IGNORE_TLS=true
SMTP_FROM_EMAIL=noreply@example.com
```

Anonymous read access in the storage is open only under `S3_BUCKET/S3_PREFIX/` (`app/` by default), because the browser loads avatars and screenshots directly from `CDN_URL`. The rest of the bucket and the object listing require a key. How the backend works with the storage: [File storage](/en/backend/storage).

::: tip Port already in use
If PostgreSQL or Redis is already running on the host, set different `PGSQL_PORT` / `REDIS_PORT` values in `.env` (for example `5433`): compose will expose the container on that port, and the backend will connect to it.
:::

::: warning Development only
This compose file is not meant for production: the default credentials are known to everyone, and SeaweedFS runs in the single-process `mini` mode. Deployment is described on the [Deployment](/en/backend/deployment) page.
:::

## The whole app in Docker Compose

To look at the app without Node.js on the host, or to check the production build itself, you can run it in compose together with the services. This is the same image as for production ([`Dockerfile`](https://github.com/Blazheiko/vibe-template/blob/main/Dockerfile)): the backend serves the built frontend (`SERVE_STATIC=true`), so everything works from a single origin `http://localhost:3000`. There is no hot reload here: after code changes the image has to be rebuilt. For daily development, `pnpm dev` remains the way to go.

```bash
make app-build   # scripts/docker-build.sh: images acme:local and acme-landing:local
make app-up      # services + migrate + app + landing, waits until they are healthy
make app-seed    # optional: reference data and demo accounts from SEED_* in .env
make app-logs    # app log
make app-down    # stop only the app, services keep running (back to make dev)
make services-down   # stop everything
```

The app, migrations and the landing are described in compose under the `app` profile, so `make services-up` does not start them.

| Service   | What it does                                                                                                                                                                                      |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `migrate` | runs `pnpm db:create:prod && pnpm db:migrate` once and exits                                                                                                                                      |
| `app`     | `node dist/index.js` on `127.0.0.1:APP_PORT` (3000); starts after `migrate` succeeds. `up --wait` waits for its `HEALTHCHECK` (`/api/ready`)                                                      |
| `landing` | the [landing page](/en/landing/) on nginx, `127.0.0.1:LANDING_PORT` (8080); its buttons lead to `http://localhost:APP_PORT`, so change the ports before `make app-build`. Healthcheck: `/healthz` |

[`scripts/docker-build.sh`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/docker-build.sh) builds the image with the tag `APP_IMAGE` (`acme:local` by default) and labels it with the git revision. The frontend is built without Sentry and without `VITE_BASE_URL`, that is, with the API on the same origin. Extra arguments are passed to `docker build`, for example `make app-build ARGS=--no-cache`. Compose neither builds nor pulls the image (`pull_policy: never`): without `make app-build`, `app:up` fails with the error `No such image: acme:local`.

**Variables.** Containers receive the whole `packages/backend/.env` (`APP_KEY`, AI and OAuth keys, VAPID, limits), but compose overrides the values that must be different inside the compose network:

| What                     | Value in the container                                                                                                                |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| app address              | `APP_URL`, `FRONTEND_URL` = `http://localhost:APP_PORT`, `DOMAIN=localhost:APP_PORT`                                                  |
| mode                     | `APP_ENV=local`, `APP_IS_PRODUCTION=false`, `SERVE_STATIC=true`, `DOC_PAGE=false`                                                     |
| API prefix               | `API_PATH_PREFIX`: from the shell, else from `packages/backend/.env`, else `api`, as in `pnpm app:build`                              |
| PostgreSQL, Redis        | `PGSQL_HOST=postgres`, `PGSQL_PORT=5432`, `REDIS_HOST=redis`, `REDIS_PORT=6379`                                                       |
| S3                       | `S3_ENDPOINT=http://s3:8333`, keys and bucket are the same as for the `s3` service; `CDN_URL=http://localhost:S3_HOST_PORT/S3_BUCKET` |
| mail                     | Mailpit: `SMTP_ENABLED=true`, `SMTP_HOST=mailpit`, `SMTP_PORT=1025`, no TLS                                                           |
| origins for CSRF and CSP | `CSRF_ALLOWED_ORIGINS`, `CSP_API_ORIGIN`, `CSP_WS_ORIGIN` are empty, so they are taken from `APP_URL` and `DOMAIN`                    |

`APP_ENV=local` is needed for the same reason as in `pnpm prod:local`: it is plain http. With `production`, the session cookie would have the `Secure` flag, the WebSocket would get `wss://`, and CSP would add `upgrade-insecure-requests`. Everything else, including `CSRF_ENFORCE` and `CSRF_STRICT_ORIGIN`, is taken from your `.env` unchanged.

::: tip Port 3000 already in use
`make dev` also listens on port 3000. To go back to development, run `make app-down`: it removes the `app` and `migrate` containers and leaves the services. To run both at the same time, stop `make dev` or set a different `APP_PORT` in `.env`, for example `APP_PORT=3001`: then the app will be at `http://localhost:3001`, and all addresses in the table above will adjust to that port.
:::

Verified (2026-11-06, Docker Desktop on macOS):

- after `make app-up` all containers are `healthy`, `migrate` exited with code 0;
- `/api/ready` returns `ok`, `/` serves the SPA with a CSP that contains the app origin and `CDN_URL`;
- demo user login through CSRF; with `CSRF_ENFORCE=true` a foreign origin gets `403 origin_mismatch`;
- an avatar is uploaded to SeaweedFS and read by the browser from `CDN_URL`;
- a password reset email with a link to `http://localhost:<APP_PORT>` shows up in Mailpit;
- the WebSocket at `ws://localhost:<APP_PORT>/api/websocket` opens;
- `make services-up` starts only the four services, `make services-down` also stops the app.

## What you need now and what you can configure later

Signing in requires PostgreSQL and Redis. The `base` profile uses standard PostgreSQL. The `support` module requires the pgvector extension. The generator selects the appropriate Docker image. Rows for optional modules apply only if you have installed them.

| Service                                  | For startup  | Variables                                          | What happens without it                                                                                                                                                                                                                                                                                                                                                                                                          | Details                                                       |
| ---------------------------------------- | ------------ | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| PostgreSQL                               | **required** | `PGSQL_*`                                          | The server does not work. With `support` installed, `db:migrate` without pgvector stops at the `support` module's migration even if you do not need AI                                                                                                                                                                                                                                                                           | [Database](/en/backend/database#pgvector)                     |
| Redis                                    | **required** | `REDIS_*`                                          | No sessions: login is impossible                                                                                                                                                                                                                                                                                                                                                                                                 | [Authentication](/en/backend/auth)                            |
| SMTP                                     | no           | `SMTP_ENABLED`, `SMTP_*`                           | Emails are neither sent nor put in the [queue](/en/backend/queue). `forgot-password` responds `200` and enqueues and logs nothing. Registration and the resend log a `warn` `Verification email not enqueued` with the reason (`Email service is disabled`, …), notices an `info` `Mail not configured: notice not enqueued`; linking an address answers with a configuration error. Demo accounts already have a verified email | [Mail](/en/backend/mail)                                      |
| S3 (local SeaweedFS)                     | no           | `S3_*`, `CDN_URL`                                  | Avatar upload returns `500 Failed to upload avatar`; knowledge base article screenshots are not saved                                                                                                                                                                                                                                                                                                                            | [File storage](/en/backend/storage)                           |
| AI provider                              | no           | `AI_TEXT_DRIVER`, `OPENAI_*`, `XAI_*`, `MISTRAL_*` | The support chat shows `Failed to open support chat`, the log says `OpenAI is not configured`. Knowledge base embeddings require `OPENAI_API_KEY` specifically                                                                                                                                                                                                                                                                   | [AI](/en/backend/ai)                                          |
| VAPID keys (Web Push)                    | no           | `VAPID_*`                                          | `GET /api/push-subscriptions/vapid-public-key` → `500 VAPID keys not configured`, push subscription is impossible                                                                                                                                                                                                                                                                                                                | [Web Push](/en/backend/web-push-notification#generating-keys) |
| SMS provider                             | no           | `AUTH_PHONE_ENABLED`, `AUTH_SMS_*`                 | Registration, linking and the password reset by SMS are disabled: `400 Phone authentication is disabled`; sign-in by number and password works only with `AUTH_PHONE_ENABLED`                                                                                                                                                                                                                                                    | [Authentication](/en/backend/auth#sign-in-methods)            |
| OAuth (Google, GitHub, GitLab, Facebook) | no           | `GOOGLE_*`, `GITHUB_*`, `GITLAB_*`, `FACEBOOK_*`   | Social login buttons are not shown: the frontend takes the list of configured providers from `GET /api/auth/oauth/providers` ([SocialAuthButtons.vue](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/components/SocialAuthButtons.vue)). A provider appears once its `*_CLIENT_ID`, `*_CLIENT_SECRET` and `*_REDIRECT_URI` are set                                                                   | [Authentication](/en/backend/auth#sign-in-methods)            |
| Sentry                                   | no           | `SENTRY_*`                                         | Errors only appear in the logs                                                                                                                                                                                                                                                                                                                                                                                                   | [Observability](/en/backend/observability)                    |

Connect integrations when your scenario gets to them: the variables are described on the [Configuration](/en/backend/configuration) page.
