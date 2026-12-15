---
sidebar:
    group: first-day
    order: 20
    label: '2. Quick start'
---

# Quick start

Create your own app called `acme` and run it locally. By the end of this guide you can open the site and sign in with a demo account.

## Prerequisites

Install Git, Make, [Node.js 24.22.2](https://github.com/Blazheiko/vibe-template/blob/main/.nvmrc), pnpm 9 or later and Docker with Compose. Start Docker. It downloads PostgreSQL and Redis on the first run. On Windows, use [WSL2](/en/reference/make#windows).

If you do not have Make, follow [Run with pnpm](/en/guide/pnpm) for the complete sequence of commands.

## 1. Create your own app

If you already used **Use this template** on GitHub, follow the [instructions for your GitHub copy](/en/guide/new-project#from-github-s-use-this-template) instead of generating a second copy. Otherwise, follow the steps below.

**Prepare the template.** If you already have the template, open its folder in a terminal and skip the next two commands. Otherwise, open the folder where you keep your projects and download the template once.

```bash
git clone https://github.com/Blazheiko/vibe-template.git
cd vibe-template
```

**Generate the project.** Run the commands below inside `vibe-template`. If you use nvm, run `nvm use` first. The `base` profile includes the core features without optional modules. You can [add modules later](/en/guide/template-add) or choose `PROFILE=full` to include them all. You can replace `acme` with your own name in both commands that use it.

```bash
make install
make new-project NAME=acme PROFILE=base
cd ../acme
```

You now have two folders side by side. Keep `vibe-template` for future projects. **Run all remaining commands inside `acme`**. It already has its own `packages/backend/.env` file.

**Start the app.**

```bash
make first-run
make dev
```

`make first-run` installs the new project's dependencies, starts the services and creates the database and demo accounts. Once `make dev` starts the servers, open `http://localhost:5173`. Leave the terminal running.

**Can you see the sign-in page?** Continue with [step 5](#_5-health-check) in a second terminal or [sign in](#sign-in) now. Steps 2–4 explain how to set up and run the app manually. You can skip them for now.

## 2. The `.env` file for the backend

For manual setup, run `make setup` after `cd ../acme`. It installs dependencies and builds the shared package. It preserves your existing `packages/backend/.env` file.

The generator has already written application keys and demo passwords to that file. Keep the generated values for your first Docker run. The example below is for reference. Do not copy the placeholders in angle brackets over your passwords. See [`.env.optional.example`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/.env.optional.example) for optional settings.

```dotenv
APP_KEY=<random-string-at-least-32-chars>

PGSQL_HOST=127.0.0.1
PGSQL_PORT=5432
PGSQL_USER=postgres
PGSQL_PASSWORD=<your-pg-password>
PGSQL_DB_NAME=acme

REDIS_HOST=127.0.0.1
REDIS_PORT=6379
REDIS_PASSWORD=<your-redis-password>

# host and port the browser uses to connect to the WebSocket
DOMAIN=127.0.0.1:3000

# demo accounts for the first login (see step 3)
SEED_ADMIN_EMAIL=admin@example.com
SEED_ADMIN_PASSWORD=<admin-password-8-32-chars>
SEED_USER_EMAIL=user@example.com
SEED_USER_PASSWORD=<user-password-8-32-chars>

```

Notes:

- **The database** is read only from the `PGSQL_*` variables ([config/database.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/database.ts)); drizzle-kit takes the same values ([`drizzle.config.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/drizzle.config.ts)). Unset variables get the defaults `127.0.0.1:5432`, `postgres`, database `acme`.
- **Redis**: `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`, `REDIS_PREFIX` ([config/redis.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/redis.ts)). If Redis runs without a password, leave `REDIS_PASSWORD` empty.
- **`SERVE_STATIC`** (default `false`): in dev Vite serves the frontend. `true` is needed only when `packages/backend/public` contains a built frontend; without that directory the server prints a warning and starts without static files.
- **`DOMAIN`** together with the port: the frontend connects to the WebSocket at `ws://<DOMAIN>/api/websocket`. Without a port the browser goes to port 80, login will work, but the header will show the **Disconnected** status and real-time features will not work.
- **`SEED_*`** are the logins and passwords of the demo accounts that `db:seed --demo` creates. The password must be 8 to 32 characters (as in the login form). These are local test values, do not use them anywhere else.
- **`APP_KEY`** is needed for OTP hashing when phone-auth is enabled (at least 32 characters, see [validate-runtime-config.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/start/validate-runtime-config.ts)). With `AUTH_PHONE_ENABLED=false` the server starts without it, but it is better to set it right away.

The full list of variables with defaults is on the [Configuration](/en/backend/configuration) page.

### Services via Docker Compose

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

### The whole app in Docker Compose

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

### What you need now and what you can configure later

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

## 3. Database

If you ran `make first-run`, the database and demo accounts are ready. For manual setup, wait for `make services-up` to finish and run these commands inside the app folder:

```bash
make db-create          # create the database named by PGSQL_DB_NAME
make db-migrate         # create tables and apply schema changes
make db-seed ARGS=--demo  # add the accounts used in step 6
```

For the `acme` project, `Database "acme" already exists.` means the database is already there. Continue with `make db-migrate`. Read more about [migrations and seed data](/en/backend/database).

## 4. Run

```bash
make dev
```

[The dev script](https://github.com/Blazheiko/vibe-template/blob/main/package.json) builds `shared` and the backend automatically, then starts all three servers. When you edit [shared code](/en/guide/project-structure) in `packages/shared/src`, save the file. All three servers read the source directly.

**Next time**, run `make services-up` if the Docker services have stopped, then `make dev`. Press Ctrl+C to stop the dev servers.

**After pulling updates** (`git pull`), run `pnpm install`, `make env` (to an existing `.env` it adds only the missing queue keys and leaves the rest alone) and `make db-migrate` (new migrations, for example the `jobs` table of the [job queue](/en/backend/queue)) before `make dev`. Without the keys the server does not start; without the migration every enqueue fails and no mail goes out.

| Service                    | URL                                                                                                                                                                                                                                                                             | Source                                                                                                   |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Backend (HTTP + WebSocket) | `http://localhost:3000` (`PORT`, `HOST=0.0.0.0`)                                                                                                                                                                                                                                | [config/app.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/app.ts) |
| Frontend (Vite)            | `http://localhost:5173`; `/api` (including the WebSocket `/api/websocket`) is proxied to `127.0.0.1:3000`; Vite takes the prefix and the port from the backend `API_PATH_PREFIX` and `PORT` ([one source](/en/backend/configuration#one-source-for-the-api-address-and-prefix)) | [vite.config.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/vite.config.ts)  |
| Landing page (Vite)        | `http://localhost:5175`; the buttons lead to `FRONTEND_URL` (`http://localhost:5173`), its own address is `LANDING_URL` from `.env` ([Landing page](/en/landing/))                                                                                                              | [vite.config.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/landing/vite.config.ts)   |

The backend log should show the line `Listening http://0.0.0.0:3000`, and Vite should show `Local: http://localhost:5173/`.

Packages can also be started separately: `make dev-backend` / `make dev-frontend` / `make dev-landing` (see [make commands](/en/reference/make)).

## 5. Health check

The `GET /ping` route is declared in [http-routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/http-routes.ts). HTTP routes have the prefix `API_PATH_PREFIX`, `api` by default:

```bash
curl -i http://127.0.0.1:3000/api/ping
```

```text
HTTP/1.1 200 OK
content-type: application/json
...
{"status":"ok"}
```

Through the Vite proxy, the same request works at `http://localhost:5173/api/ping`.

## 6. First scenario: from login to logout

`/api/ping` shows that the server is alive. Now go through the path of a regular user to see what the template can already do. You need the demo accounts from step 3 (`db:seed --demo`).

### Sign in

Open `http://localhost:5173`, click **Sign In** and enter `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` from your `.env`.

![Login form](/screenshots/login.jpg)

**Expected result:** the Dashboard opens (`/dashboard`): a greeting, the Account, Security (active sessions, the authenticator app and passkeys), Notifications (with the unread count) and optional Support cards, and for an administrator an admin card with its pages. The connection status shows in the header only while the WebSocket connection is reconnecting or lost.

![Dashboard after login](/screenshots/dashboard.jpg)

The Account card or "My Account" in the menu opens the account page. It already supports changing the password, linking a phone and email, the mode and palette, and the font size. The avatar uploads if S3 is configured (see the table above).

### Look at the requests in DevTools

Open DevTools → **Network** and refresh the page.

| What to find                | What you will see there                                                                                                                                                                                                             |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/auth/login`      | Request body with email and password. The response has `{"status":"success","user":{...},"wsUrl":...,"wsToken":...,"csrfToken":...}` and the [header](/en/reference/glossary#header) `Set-Cookie: uapi=...; HttpOnly; SameSite=Lax` |
| `GET /api/main/init`        | A request on every app load. The browser sends the `uapi` cookie by itself. The response is the user data, `wsUrl`, `wsToken`, a new `csrfToken`                                                                                    |
| `websocket` (filter **WS**) | A connection `ws://127.0.0.1:3000/api/websocket` with status `101`. The **Messages** tab shows the messages the client and server exchange                                                                                          |
| any `POST` after login      | The `x-csrf-token` header: the frontend adds it by itself                                                                                                                                                                           |

The `GET /api/main/init` response for a logged-in user (tokens shortened):

```json
{
    "status": "ok",
    "csrfToken": "<…>",
    "user": {
        "id": "1",
        "name": "Admin",
        "email": "admin@example.com",
        "phone": null,
        "emailVerified": true,
        "emailVerifiedAt": "2026-10-25T15:05:42.229Z",
        "avatar": null,
        "role": "admin",
        "createdAt": "2026-10-25T17:05:42.143Z",
        "updatedAt": "2026-10-25T17:05:42.143Z",
        "preferences": {
            "locale": null,
            "timeZone": null,
            "theme": null,
            "colorTheme": null,
            "fontSize": null
        },
        "revision": "0"
    },
    "wsUrl": "ws://127.0.0.1:3000/api/websocket",
    "wsToken": "<…>",
    "storage": {
        "cdnUrl": "",
        "s3Prefix": "app",
        "s3StaticDataPrefix": "public",
        "s3DynamicDataPrefix": "uploads"
    }
}
```

The `user` of the `POST /api/auth/login` answer has the same shape, without `preferences` and `revision`, and its `email` is `null` for a phone-only account (here: `""`).

What happens here is explained on the [How the backend works](/en/guide/how-backend-works#how-sessions-work) page.

### Open the admin panel

The demo admin has the `admin` role, so the admin panel is available to them: open `http://localhost:5173/admin/user-online`.

**Expected result:** you are in the **User Online** list. Open the app in another browser (or an incognito window) and sign in as `SEED_USER_EMAIL`: **Demo User** appears in the list without a page refresh, because the admin panel receives the event through the WebSocket.

![Online users in the admin panel](/screenshots/admin-online.jpg)

### Sign out

Click the menu (☰) on the right in the header → **Logout**.

**Expected result:** the login form opens. The `GET /api/main/init` request now returns `401`:

```json
{
    "status": "error",
    "code": "unauthorized",
    "message": "Session expired or not found",
    "csrfToken": "<…>"
}
```

The session has been deleted from Redis, so the old [cookie](/en/reference/glossary#cookie) no longer opens anything.

### The same with curl

This scenario can be run without a browser. Cookies are stored in the `cookies.txt` file, and the CSRF token is taken from the `init` response. The token is needed even for login: `init` first creates a guest session, and the login request must come with its token. The browser adds the `Origin` header to a `POST` by itself, but curl does not, so it has to be passed explicitly: without it the server responds `403` ([why](/en/guide/csrf)).

```bash
B=http://127.0.0.1:3000/api
# Frontend origin: in dev the server trusts the origin from APP_URL and FRONTEND_URL
O='origin: http://localhost:5173'

# 0. guest session and CSRF token: the server rejects a POST without a token
CSRF=$(curl -s -c cookies.txt -b cookies.txt $B/main/init | sed -E 's/.*"csrfToken":"([^"]+)".*/\1/')

# 1. login: the server sets the session cookie
curl -s -c cookies.txt -b cookies.txt -H "$O" -H 'content-type: application/json' -H "x-csrf-token: $CSRF" \
  -d '{"identifier":"user@example.com","password":"<user-password>"}' $B/auth/login

# 2. who am I: the cookie is sent automatically
curl -s -b cookies.txt $B/main/init

# 3. logout: after login the token is new, take it again from init
CSRF=$(curl -s -b cookies.txt -c cookies.txt $B/main/init | sed -E 's/.*"csrfToken":"([^"]+)".*/\1/')
curl -s -b cookies.txt -c cookies.txt -X POST -H "$O" -H "x-csrf-token: $CSRF" $B/auth/logout

# 4. after logout: 401
curl -s -o /dev/null -w '%{http_code}\n' -b cookies.txt $B/main/init
```

The login body is described by the schema [`login.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/schemas/auth/login.ts): `identifier` is an email or a phone, `password` is the password. The schema rejects unknown fields: with the old `email` field instead of `identifier` the server responds `422 validation_failed`.

## Troubleshooting

| Symptom                                                                                                                               | Cause and solution                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The log says `SERVE_STATIC=true, but the static directory is missing`, pages on `:3000` are not served                                | `SERVE_STATIC=true` is enabled, but the `packages/backend/public` directory does not exist ([static-server.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/static-server.ts)). The API works. Set `SERVE_STATIC=false` or build the frontend into `packages/backend/public`. |
| `db:migrate` stops with `support module: the PostgreSQL server has no pgvector extension` or `… may not install the vector extension` | PostgreSQL has no pgvector (use the `pgvector/pgvector` image, `POSTGRES_IMAGE`) or the role may not install the extension (the DB administrator runs `CREATE EXTENSION vector`). See [Database → pgvector](/en/backend/database#pgvector)                                                                              |
| `ECONNREFUSED` / authentication error during `db:*`                                                                                   | Check `PGSQL_HOST`, `PGSQL_PORT`, `PGSQL_USER`, `PGSQL_PASSWORD`.                                                                                                                                                                                                                                                       |
| Redis errors (`NOAUTH`, `ECONNREFUSED`)                                                                                               | `REDIS_PASSWORD` and `REDIS_PORT` must match the Redis server settings.                                                                                                                                                                                                                                                 |
| `bind: address already in use` for 5432/6379/3000/5173                                                                                | The port is already taken. Free it or change the port (`-p <host-port>:5432` in Docker plus the matching variable in `.env`, `PORT` for the backend).                                                                                                                                                                   |
| The server prints `start success`, but `curl /api/ping` gives `connection refused`, the log says `Listening unix socket:`             | `APP_UNIX_PATH=` is empty, and your code version does not include the fix yet. Remove the `APP_UNIX_PATH` line from `.env`.                                                                                                                                                                                             |
| After login the header shows **Disconnected**, the console shows `WebSocket error`, `1006`                                            | `DOMAIN` without a port. Set `DOMAIN=127.0.0.1:3000` and restart the backend.                                                                                                                                                                                                                                           |
| `pnpm install` complains about engines                                                                                                | Switch to the Node from `.nvmrc` (`nvm use`) and pnpm `>=9`.                                                                                                                                                                                                                                                            |
| Phone-auth does not start because of the OTP secret                                                                                   | Set `APP_KEY` or `AUTH_OTP_HMAC_KEY` with a length of at least 32 characters.                                                                                                                                                                                                                                           |

::: tip Next step
[How the backend works](/en/guide/how-backend-works): what happened with each request you just saw in DevTools.
:::
