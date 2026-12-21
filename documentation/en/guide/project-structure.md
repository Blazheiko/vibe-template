---
sidebar:
    group: guide
    order: 10
---

# Project structure

The repository is a pnpm workspace. It includes all packages from `packages/*` and the `documentation` package ([pnpm-workspace.yaml](https://github.com/Blazheiko/vibe-template/blob/main/pnpm-workspace.yaml)):

<!-- snippet: pnpm-workspace.yaml -->

```yaml
packages:
    - 'packages/*'
    - 'documentation'
```

## Workspace packages

| Package         | Path                | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `backend`       | `packages/backend`  | HTTP/WebSocket server on uWebSockets.js, Drizzle, Redis, S3, email, AI ([package.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/package.json))                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `frontend`      | `packages/frontend` | Vue 3 + Vite application: PWA, i18n, Pinia, Vitest, Playwright e2e ([package.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/package.json))                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `shared`        | `packages/shared`   | Shared contracts: `access`, `api-prefix`, `audit`, `brand`, `brands`, `contracts`, `dev-backend`, `enums`, `errors`, `guards`, `limits`, `mfa`, `notifications`, `patterns`, `product`, `responses`, `schemas`, `utils`, `ws-client` — separate subpath exports ([package.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/package.json)). The `features/<name>/` folder (`contract.ts`, `schemas.ts`) is absent from a fresh template: `pnpm gen:resource <name>` creates it, and the `shared/features/*/contract` and `shared/features/*/schemas` exports are already declared |
| `landing`       | `packages/landing`  | The template's static landing page with Log in and Sign up buttons: Vue 3 + Vite, prerendered without JavaScript, an nginx image ([Landing page](/en/landing/), [package.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/landing/package.json))                                                                                                                                                                                                                                                                                                                                        |
| `documentation` | `documentation`     | This documentation site on VitePress ([package.json](https://github.com/Blazheiko/vibe-template/blob/main/documentation/package.json))                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

The frontend, backend and landing page use `shared` for code they have in common, such as data types. **Run `make dev` to develop all three.** It builds `shared` and the backend automatically before starting the servers.

- **While editing**, save the file in `packages/shared/src`. All three dev servers and Vitest read these source files directly through the [shared-source setting](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/package.json).
- **When checking changes**, `pnpm typecheck` and `pnpm lint` build the compiled files in `packages/shared/dist` automatically.
- **When building for production**, `make build` builds packages in dependency order. If you run `vite build` directly after editing `shared`, run `pnpm build:shared` from the repository root first. Production builds and Docker use the compiled files.

## Key directories

```
.
├── packages/
│   ├── backend/
│   │   ├── src/
│   │   │   ├── app/        # features, modules, shared, http, realtime, scheduler, queue, ports, start
│   │   │   ├── config/     # configuration (app, auth, cors, csp, csrf, database, mail, redis…)
│   │   │   ├── database/   # db.ts, redis.ts, schema.ts, relations.ts, modules/
│   │   │   ├── drizzle/    # migrations/ (generated by drizzle-kit)
│   │   │   ├── scripts/    # CLIs: create-database, seed, run-job, keys…
│   │   │   ├── vendor/     # the core: start, routing, validation, scheduler, queue, utils, constants, contracts, types
│   │   │   ├── architecture/ # layering.spec.ts: layer rules, the core boundary
│   │   │   ├── test-support/ # temporary DB, test Redis, factories/, fixtures
│   │   │   └── index.ts    # entry point
│   │   └── drizzle.config.ts
│   ├── frontend/           # src/, public/, e2e/ (Playwright), vite.sw.config.ts
│   ├── shared/             # src/{access,api-prefix,audit,brand,brands,contracts,dev-backend,enums,errors,guards,limits,mfa,notifications,patterns,product,responses,schemas,utils,ws-client}, test/
│   └── landing/            # src/{components,content,styles}, build/ (addresses, prerender, checks), nginx/
├── documentation/          # VitePress
├── Dockerfile
├── init.sh                 # make init: install, build-shared, make check, build
├── feature_list.json
└── pnpm-workspace.yaml
```

Generated directories (`dist/`, `node_modules/`, Playwright reports, coverage) are not edited by hand ([AGENTS.md](https://github.com/Blazheiko/vibe-template/blob/main/AGENTS.md)).

## Backend import aliases

The backend uses Node.js subpath imports (`#...`). They are declared twice: in `imports` of [packages/backend/package.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/package.json) — for the runtime (they point to `dist/`), and in `compilerOptions.paths` of [packages/backend/tsconfig.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/tsconfig.json) — for TypeScript (they point to `src/`).

| Alias         | Runtime (`package.json`)        | TypeScript (`tsconfig.json`) |
| ------------- | ------------------------------- | ---------------------------- |
| `#app/*`      | `./dist/app/*`                  | `./src/app/*`                |
| `#config/*`   | `./dist/config/*`               | `./src/config/*`             |
| `#vendor/*`   | `./dist/vendor/*`               | `./src/vendor/*`             |
| `#database/*` | `./dist/database/*`             | `./src/database/*`           |
| `#logger`     | `./dist/vendor/utils/logger.js` | `./src/vendor/utils/logger`  |
| `#drizzle/*`  | `./dist/drizzle/*`              | `./src/drizzle/*`            |

::: tip
When adding a new alias, update both places at the same time. Targets in `paths` are set with explicit relative paths (`./src/...`) — `baseUrl` is not used.
:::

## Pinned tool versions

According to [AGENTS.md](https://github.com/Blazheiko/vibe-template/blob/main/AGENTS.md):

- **TypeScript `6.0.3`** — pinned in the root ([package.json](https://github.com/Blazheiko/vibe-template/blob/main/package.json)) and in the packages (`backend`, `frontend`, `shared`, `landing`, `documentation`). Versions should be kept aligned.
- **`@typescript-eslint/*`** are kept on a TS 6-compatible line via `pnpm.overrides` in the root `package.json`; update them together with `typescript-eslint`.
- **No `baseUrl`** in the backend `tsconfig`: it is deprecated in TypeScript 6 and will stop working in TypeScript 7.
- **`drizzle-orm` and `drizzle-kit` `1.0.0-rc.5`** — a release candidate; upgrade both together to the same exact version. Relations use Relational Queries v2 (`defineRelations` in [relations.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/relations.ts)), migrations use the 1.0 "folder per migration" format ([migrations](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/drizzle/migrations)).
- **Node.js `^24.22.2`**, **pnpm `>=9`** (`packageManager: pnpm@9.15.0`).

For more on the backend, see the [Backend](/en/backend/) section; for commands, see [Scripts](/en/reference/scripts).
