---
sidebar:
    group: guide
    order: 15
---

# Run with pnpm without Make

This is an alternative to the [quick start](/en/guide/getting-started). You need Git, Node.js 24.22.2, pnpm 9 or later and a running Docker installation with Compose. If you already created your app, open its folder and start at step 2.

## 1. Create a project from the template

If you already have the template, open its folder. Otherwise, download it:

```bash
git clone https://github.com/Blazheiko/vibe-template.git
cd vibe-template
```

Install the generator’s dependencies in the template folder and create your project. You can replace `acme` in the last two commands.

```bash
pnpm install
pnpm new-project --name acme --profile base
cd ../acme
```

## 2. Prepare the app

The generator ends with a list of Make commands. Steps 2 and 3 are the same list in pnpm form: `make setup` is the install, `env-init.mjs` and `build:shared` below, `make services-up` is `pnpm services:up`, and `make db-create db-migrate` and `make db-seed` are the `db:` scripts.

You are now in the separate `acme` folder. Install the app’s own dependencies. The [env-init.mjs script](https://github.com/Blazheiko/vibe-template/blob/main/scripts/env-init.mjs) creates `packages/backend/.env` if the file is missing. It does not rewrite an existing file, it only adds the queue keys (`QUEUE_PAYLOAD_KEYS`, `QUEUE_DEDUPE_KEY`) it lacks. The values created by the generator are preserved: the output says `… .env already exists, left as is`.

```bash
pnpm install
node scripts/env-init.mjs
pnpm build:shared
```

## 3. Start the services and create the database

Run each command in order. Wait for the Docker containers to start. The final command adds demo accounts. **What you should see:** `Database "acme" created successfully.` after `db:create` and the seed report (`admin: inserted`, `admin TOTP: inserted (generated)` with the `secret:` and `otpauth:` lines, `user: inserted`). The demo admin needs the secret to sign in, see [Quick start](/en/guide/getting-started#_1-create-your-own-app).

```bash
pnpm services:up
pnpm --filter backend db:create
pnpm --filter backend db:migrate
pnpm --filter backend db:seed --demo
```

## 4. Open the app

Run `pnpm dev` and leave the terminal open. Visit `http://localhost:5173` in your browser. Sign in with `SEED_USER_EMAIL` and `SEED_USER_PASSWORD` from `packages/backend/.env`. Use a second terminal to [check the backend response](/en/guide/getting-started#_5-health-check).

Press Ctrl+C to stop the dev servers. Next time, run `pnpm services:up` if the containers have stopped, then `pnpm dev`. You only need to generate the project once.

### When to build `shared`

- **First install:** `pnpm build:shared` in step 2 builds it once.
- **Daily work:** you do not build it. `pnpm dev` builds it before it starts the servers, and while the servers run they read `packages/shared/src` directly, so saving a file is enough.
- **Checks and production:** `typecheck` and `lint` build `packages/shared/dist` themselves. Run `pnpm build:shared` yourself only before `vite build` or another command that reads `dist/`. Production builds and Docker use `dist/`. See [Project structure](/en/guide/project-structure).

See the [pnpm scripts reference](/en/reference/scripts) for test and build commands.
