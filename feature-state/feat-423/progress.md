# feat-423 progress

## State

Implemented; PR to `dev` open. Step A of [the api-playground extraction plan](../../docs/plan/api-playground-extraction.md). Next: review, then the last commit moves the row to the archive and removes this folder; then step B (external repository).

## Changes

- `vendor/utils/routing/doc-routes-policy.ts`: `docRoutesPolicy` → `enabled` | `disabled` | `refuse`; used by the registration and the handler (`vendor/start/server.ts`) and at start (`app/start/validate-runtime-config.ts`: `refuse` throws, `enabled` logs `/doc/routes is enabled … served at HOST:PORT/<prefix>/doc/routes`).
- `serialize-routes.ts`: explicit fields, `RoutesDoc` / `RouteDocNode` / `RouteDocGroup` / `RouteDocRoute`, `version: 1`, `serializeRoutesDoc`; fixture `__fixtures__/routes-doc.v1.json` + `routes-doc-contract.spec.ts` (`UPDATE_ROUTES_DOC_FIXTURE=1` rewrites it).
- One case table `test-support/doc-routes-cases.ts` (6 enabled, 6 disabled, 8 refuse) for the policy, the start check and the registration (L-2 in `security-regressions.spec.ts`); `server-rate-limit.spec.ts` enables the route with `APP_ENV=local`.
- `manual-test` removed: `public-test/` deleted, `static-server.ts` serves `./public` only, `cacheFile` / `cacheStaticSource` take an explicit root (specs use temp dirs or `vendor/start/__fixtures__/static/`).
- `.env.example` `DOC_PAGE=false`; `dev:manual_test` → `dev:playground` (sets `DOC_PAGE=true`); Makefile, Dockerfile comment, README (update note), playground README.
- api-playground: a route at the top level of the table (`/ping`) went to `mergeGroupsByPrefix` as a group and broke loading ("group.group is not iterable"; the table had the same nesting before this feature). It now goes into a root group; test added to `api-doc.spec.ts`.
- Docs (uk + en): `backend/routing.md` (rule, format v1, version policy, proxy restriction for a dev server), `configuration.md` (DOC_PAGE + update note), `security.md`, `caching-etag.md`, `deployment.md`, `playground/index.md`, `reference/glossary.md` (Manual-test mode row removed), `roles-capabilities.md`, `scripts.md`, `make.md`.

## Review fixes (2026-12-11)

- P2 `url` / `contractPath`: the full-path rule (contract route → `/<pathPrefix>/<contractPath>`, no group prefixes; otherwise group prefixes + `url`) with a nested-group example in `backend/routing.md` (both locales) and in the `RouteDocRoute.url` comment; the fixture's contract route is now `/orders/cancel` like a real contract route.
- P2 CORS: the playground diagnostics (both locales) say the route map never loads cross-origin (`/doc/routes` sets no CORS headers): clear `baseUrl` / `VITE_API_BASE_URL` and use the same-origin proxy.
- P3 OpenAPI: the routing note follows Ф5 (`pnpm openapi` planned as a separate output, not a replacement of `/doc/routes`), under `::: warning План`.
- Plan B: copy `shared/ws-client` with its test; root-provided `eslint` and `@vitest/eslint-plugin` become own devDependencies; WS address in proxy mode from `location.host` + `VITE_API_PATH_PREFIX`, and the `internal/v1` acceptance records the actual WS URL; the `contractPath` rule in the client contract item.
- After the fixes: `make check` exit 0 (backend 4352, frontend 2061, api-playground 129, landing 103, shared 171, scripts 240, documentation 34); `pnpm docs:build && pnpm docs:verify` passed.

## Evidence of Completion

- `./init.sh` baseline green before changes.
- `make check` exit 0: backend 301 files / 4352 tests, frontend 151 / 2061, api-playground 12 / 129, landing 6 / 103, shared 171, scripts 240.
- `make test-pg` (temporary pgvector:pg16 on :55432 + redis:7 on :56379): 79 files, 739 tests passed, 0 skipped. `make test-redis`: 23 files, 257 passed, 0 skipped.
- `pnpm docs:build && pnpm docs:verify`: all checks passed; anchors `#коли-маршрут-є`, `#формат-відповіді-версія-1`, `#when-the-route-exists`, `#response-format-version-1` present.
- After the playground fix: `pnpm --filter api-playground typecheck`, `lint:check`, `test` (129 passed).
- By hand (backend from `src/index.ts`, env from the shell over `.env`):
    - `APP_ENV=local DOC_PAGE=false` (as `.env.example`): `/api/doc/routes` 404, no warning;
    - `APP_ENV=local DOC_PAGE=true` (old `.env`, and the README command): 200, `version 1`, 27 HTTP / 3 WS top-level nodes, warning in the log;
    - `APP_ENV=production DOC_PAGE=true`: no start, `DOC_PAGE=true is not allowed in a production-like environment …`;
    - `APP_ENV=manual-test DOC_PAGE=true`: no start, `… in APP_ENV="manual-test" …`;
    - `APP_ENV=local make dev-playground`: UI on :5174 lists the routes (40 groups, 98 routes), `GET api/ping` from the Test form → 200 `{"status":"ok"}`.
