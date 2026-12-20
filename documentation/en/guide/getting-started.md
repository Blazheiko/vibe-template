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

**What you should see:** at the end `make new-project` prints

```text
Created /…/acme
  profile base, modules: none
  …
  packages/backend/.env: new APP_KEY, MFA_ENCRYPTION_KEYS, QUEUE_PAYLOAD_KEYS and QUEUE_DEDUPE_KEY; demo accounts:
    admin  admin@example.com  <password>
    user   user@example.com  <password>

Next: cd into it, then make setup, make services-up, make db-create db-migrate,
make db-seed ARGS=--demo and make dev (documentation/en/guide/new-project.md).
```

You now have two folders side by side. Keep `vibe-template` for future projects. **Run all remaining commands inside `acme`**. It already has its own `packages/backend/.env` file.

**Start the app.**

```bash
make first-run
make dev
```

`make first-run` installs the new project's dependencies, starts the services and creates the database and demo accounts. It runs the steps that `make new-project` prints at the end (`make setup`, `make services-up`, `make db-create db-migrate`, `make db-seed ARGS=--demo`), so you do not type them one by one.

**What you should see after `make first-run`:** the seed report and a hint

```text
admin: inserted
admin TOTP: inserted (generated)
  secret:  <base32 secret>
  otpauth: otpauth://totp/…
user: inserted

Ready. Start the app with: make dev (SPA http://localhost:5173, landing http://localhost:5175)
Demo accounts: SEED_* in packages/backend/.env. Mail, S3, AI and more: .env.optional.example
```

Keep the `secret` (or `otpauth`) line: the demo admin signs in with a second step, a code from an authenticator app (TOTP, a one-time 6-digit code that changes every 30 seconds). Add the secret to any such app (Google Authenticator, 1Password, Aegis). The demo user signs in with the password only. Why: [Two-step sign-in (MFA)](/en/backend/mfa).

**What you should see after `make dev`:** the backend log prints `Listening http://0.0.0.0:3000` and `start success`, the Vite log `Local: http://localhost:5173/`. Then open `http://localhost:5173`. Leave the terminal running.

**Can you see the sign-in page?** Continue with [step 5](#_5-health-check) in a second terminal or [sign in](#sign-in) now. Steps 2–4 explain how to set up and run the app manually. You can skip them for now.

## 2. The `.env` file for the backend

For manual setup, run `make setup` after `cd ../acme`. It checks the tools (the `ok` lines of `make doctor`), installs dependencies and builds the shared package. It preserves your existing `packages/backend/.env` file: the output says `… .env already exists, left as is`.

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

### Services and integrations

The app needs PostgreSQL and Redis. `make first-run` starts them in Docker; later, `make services-up` starts them again and `make services-down` stops them (the data stays). Ports, optional services (S3, Mailpit), running the whole app in containers and the table of integrations you can configure later are on the page [Services and Docker Compose](/en/guide/services).

## 3. Database

If you ran `make first-run`, the database and demo accounts are ready. For manual setup, wait for `make services-up` to finish and run these commands inside the app folder:

```bash
make db-create          # create the database named by PGSQL_DB_NAME
make db-migrate         # create tables and apply schema changes
make db-seed ARGS=--demo  # add the accounts used in step 6
```

**What you should see:** `make db-create` prints `Database "acme" created successfully.`, and `make db-seed ARGS=--demo` the same report as `make first-run` above (`admin: inserted`, `admin TOTP: …`, `user: inserted`). `Database "acme" already exists.` means the database is already there. Continue with `make db-migrate`. Read more about [migrations and seed data](/en/backend/database).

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

### When to build `shared`

- **First install:** `make first-run` (through `make setup`) builds it once.
- **Daily work:** you do not build it. `make dev` builds it before it starts the servers, and while the servers run they read `packages/shared/src` directly, so saving a file is enough.
- **Checks and production:** `typecheck` and `lint` build `packages/shared/dist` themselves. Run `make build-shared` yourself only before `vite build` or another command that reads `dist/`. Production builds and Docker use `dist/`. See [Project structure](/en/guide/project-structure).

## 5. Health check

The `GET /ping` route is declared in the `health` feature ([features/health/routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/health/routes.ts)); [http-routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/http-routes.ts) only includes its group. HTTP routes have the prefix `API_PATH_PREFIX`, `api` by default:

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

Open `http://localhost:5173`, click **Sign In** and enter `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` from your `.env`. After the password the form asks for an **Authenticator code**: enter the 6-digit code from the authenticator app you added the seed's secret to. Without an app, sign in as the demo user (`SEED_USER_EMAIL`, `SEED_USER_PASSWORD`): it sees the same, except the admin area.

![Login form](/screenshots/login.jpg)

**Expected result:** the Dashboard opens (`/dashboard`): a greeting, the Account, Security (active sessions, the authenticator app and passkeys), Notifications (with the unread count) and optional Support cards, and for an administrator an admin card with its pages. The connection status shows in the header only while the WebSocket connection is reconnecting or lost.

![Dashboard after login](/screenshots/dashboard.jpg)

The Account card or "My Account" in the menu opens the account page. It already supports changing the password, linking a phone and email, the mode and palette, and the font size. The avatar uploads if S3 is configured (see the table above).

### Look at the requests in DevTools

Open DevTools → **Network** and refresh the page.

| What to find                | What you will see there                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `POST /api/auth/login`      | Request body with `identifier` (an email or a phone) and the password. For the demo user the response has `{"status":"success","user":{...},"wsUrl":...,"wsToken":...,"csrfToken":...}` and the [header](/en/reference/glossary#header) `Set-Cookie: uapi=...; HttpOnly; SameSite=Lax`. For the admin with TOTP it is `{"status":"mfa_required","methods":["totp",...]}`: the session comes from a second request, `POST /api/auth/mfa/verify` with the code |
| `GET /api/main/init`        | A request on every app load. The browser sends the `uapi` cookie by itself. The response is the user data, `wsUrl`, `wsToken`, a new `csrfToken`                                                                                                                                                                                                                                                                                                             |
| `websocket` (filter **WS**) | A connection `ws://127.0.0.1:3000/api/websocket` with status `101`. The **Messages** tab shows the messages the client and server exchange                                                                                                                                                                                                                                                                                                                   |
| any `POST` after login      | The `x-csrf-token` header: the frontend adds it by itself                                                                                                                                                                                                                                                                                                                                                                                                    |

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

**What you should see:** step 1 answers JSON with `"status":"success"`, step 2 the user data (`"status":"ok"`), step 4 prints `401`.

The login body is described by the schema [`login.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/schemas/auth/login.ts): `identifier` is an email or a phone, `password` is the password. The schema rejects unknown fields: with an unknown field such as `email` the server responds `422 validation_failed`.

## Troubleshooting

| Symptom                                                                                                                               | Cause and solution                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The log says `SERVE_STATIC=true, but the static directory is missing`, pages on `:3000` are not served                                | `SERVE_STATIC=true` is enabled, but the `packages/backend/public` directory does not exist ([static-server.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/static-server.ts)). The API works. Set `SERVE_STATIC=false` or build the frontend into `packages/backend/public`.              |
| `db:migrate` stops with `support module: the PostgreSQL server has no pgvector extension` or `… may not install the vector extension` | Only with the `support` module. PostgreSQL has no pgvector (use the `pgvector/pgvector` image, `POSTGRES_IMAGE`) or the role may not install the extension (the DB administrator runs `CREATE EXTENSION vector`). See [Database → pgvector](/en/backend/database#pgvector)                                                           |
| `ECONNREFUSED` / authentication error during `db:*`                                                                                   | Check `PGSQL_HOST`, `PGSQL_PORT`, `PGSQL_USER`, `PGSQL_PASSWORD`.                                                                                                                                                                                                                                                                    |
| Redis errors (`NOAUTH`, `ECONNREFUSED`)                                                                                               | `REDIS_PASSWORD` and `REDIS_PORT` must match the Redis server settings.                                                                                                                                                                                                                                                              |
| `bind: address already in use` for 5432/6379/3000/5173                                                                                | The port is already taken. Free it or change the port (`-p <host-port>:5432` in Docker plus the matching variable in `.env`, `PORT` for the backend).                                                                                                                                                                                |
| The server prints `start success`, but `curl /api/ping` gives `connection refused`, the log says `Listening unix socket …`            | `.env` sets `APP_UNIX_PATH`: the server listens on a unix socket instead of `HOST:PORT`. Remove the `APP_UNIX_PATH` line from `.env` (an empty value means `HOST:PORT`).                                                                                                                                                             |
| After the admin's password the form asks for an **Authenticator code**, and you have no secret                                        | `make db-seed ARGS=--demo` prints the secret (the `secret:` and `otpauth:` lines) only when it creates the admin. Sign in as the demo user, or set a new `SEED_ADMIN_EMAIL` address in `.env` and run `make db-seed ARGS=--demo` again: the seed creates a new admin and prints its secret (it does not change an existing account). |
| After login the header shows **Disconnected**, the console shows `WebSocket error`, `1006`                                            | `DOMAIN` without a port. Set `DOMAIN=127.0.0.1:3000` and restart the backend.                                                                                                                                                                                                                                                        |
| `pnpm install` complains about engines                                                                                                | Switch to the Node from `.nvmrc` (`nvm use`) and pnpm `>=9`.                                                                                                                                                                                                                                                                         |
| Phone-auth does not start because of the OTP secret                                                                                   | Set `APP_KEY` or `AUTH_OTP_HMAC_KEY` with a length of at least 32 characters.                                                                                                                                                                                                                                                        |

::: tip Next step
[How the backend works](/en/guide/how-backend-works): what happened with each request you just saw in DevTools.
:::
