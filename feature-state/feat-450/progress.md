# feat-450 — OpenAPI з контрактів

Spec: `docs/plan/template-simplification-f5-tasks.md`, section "feat-450. OpenAPI з контрактів
(опційно)". No dependencies.

**Why it is registered now.** The spec keeps feat-450 unregistered until a concrete consumer
appears. The repository owner has explicitly asked for it to be implemented (2026-12-15); that
request is the reason for the row.

## State

- 2026-12-15: started on `origin/dev` @ 12cb7e7d. `./init.sh` baseline: everything green except
  one backend test, `upload-limits.transport.spec.ts` "20 parallel 50 MiB uploads", which failed
  under the parallel load and passed alone (7/7) — a load-sensitive test, not touched here.
- 2026-12-15: implementation done, draft PR open.

## What changed

- `/doc/routes` metadata (additive, `version` stays 1; fixture only grows): `pathParams`,
  `files`, `responses`, `security` on HTTP routes. Statuses: `200`; `400` (path params, body),
  `413`/`415` (body), `422` (body or query schema), `401` (`signedInBeforeBody`), `429` (every
  route, global per-IP budget), plus what each middleware describes about itself
  (`vendor/routing/middleware-doc.ts`, `describeMiddleware`), group middlewares included and
  filtered by method. `auth_guard` → 401 + `sessionCookie`; `csrf_guard` → 403 + `sessionCookie`
    - `csrfToken` on unsafe methods; `can:*` → 403. ArkType JSON Schema now falls back on morphs
      (input) and `undefined` units (`{ not: {} }`), so query schemas get a JSON Schema.
- `multipartContract(..)(method, path, files)`: the file field names at run time (3 call sites).
- `vendor/routing/openapi.ts`: OpenAPI 3.1 from the serialized routes doc only; WS left out;
  app passes cookie/CSRF header names, scheme descriptions and the error envelope
  (`app/http/openapi-document.ts`).
- `pnpm --filter backend openapi` / `make openapi` → `packages/backend/dist/openapi.json`
  (git-ignored).
- New dev dependency `ajv@8.20.0` (pinned; already in the lockfile through
  `@modelcontextprotocol/sdk`), official OAS 3.1 schema copied to
  `src/test-support/openapi-3.1.schema.json`.
- Tests: `vendor/routing/openapi.spec.ts` (11), `app/http/openapi-document.spec.ts` (7),
  `app/http/openapi-conformance.transport.spec.ts` (5), new cases in `serialize-routes.spec.ts`.
- Docs: new page `backend/openapi.md` (uk + en), `routing.md`, `middlewares.md`, `shared/index.md`,
  `reference/make.md`, `reference/scripts.md` (both locales), scripts README, backend-feature skill.

## Evidence of Completion

- `make check`: exit 0 (third run; the first stopped on missing reference rows, fixed; the second
  on the same load-sensitive `upload-limits` transport test as the baseline). Counts: backend
  327 files / 4575 tests, frontend 150 / 2071, landing 6 / 103, shared 177, documentation 51,
  root scripts 257; format, typecheck, lint, bundle graph (864 modules), cold start
  (143.1 / 147.5 KB), migration drift, verify-makefile (67 targets) green.
- `make test-pg` (throwaway pgvector container on 5440, with `REDIS_TEST_URL` on 6390): 86 files
  / 797 tests, 0 skipped. Without `REDIS_TEST_URL`: 64 passed, 22 skipped, 517 tests.
- `make test-redis` (throwaway Redis on 6390): 26 files / 259 tests, 0 skipped.
- `pnpm docs:build && pnpm docs:verify`: green.
- Golden path by hand: `pnpm --filter backend openapi` → 86 paths / 99 operations, file
  git-ignored, 0 problems from the validator (OAS 3.1 schema + Schema Objects + `$ref`s).
    - `POST /api/notifications/{id}/read`: path param `id`; security cookie + CSRF; statuses
      200, 400, 401, 403, 413, 415, 422, 429, default; `x-middlewares` session_web, csrf_guard,
      auth_guard (from the group).
    - `POST /api/avatar/upload`: `multipart/form-data`, `avatar` binary part required; same
      security; 8 statuses + default.
    - `GET /api/account/profile`: cookie only (csrf_guard skips GET); 200, 401, 429, default.
    - `DELETE /api/push-subscriptions/{subscriptionId}`: path param, cookie + CSRF.
    - No WS route in the document (only the title and one description mention WebSocket).

## Review fixes (independent review, 2026-12-15)

1. **Success status other than 200 (IMPORTANT): fixed.** `successStatus?: 201 | 202 | 302` on
   the route (RouteConfig; passes through `assembleContractRoute` with the settings); the routes
   doc gets an additive `successStatus` and lists it in place of 200; OpenAPI describes a 302 by
   its `Location` header without a body. Declared on KB create (201), KB init (202), OAuth
   redirect/callback and support screenshot (302). `app/http/success-status.spec.ts` scans the
   app sources for `responseData.status = 2xx/3xx` (not 200), checks the table and that the
   operations list the status and not 200; removing one declaration fails it (checked).
2. **session_web undescribed (IMPORTANT): fixed.** It now describes 403 (recovery session, via
   the new `unlessRoute: 'allowInRecovery'` of a described answer) and 503 (session store). New
   `app/http/kernel-middleware-docs.spec.ts` fails on any `httpMiddlewares` entry without a
   description; the serializer spec now says "empty description or missing name adds nothing".
3. **`pnpm openapi` opened a Redis connection (MINOR): fixed; my earlier claim was wrong.** The
   main client is `lazyConnect`; `connectMainRedis()` (idempotent, failure left to the health
   listener and retryStrategy) is called by `src/index.ts` at module start and by the 4 CLIs
   that use Redis (run-job, purge-llm-prompts, user-mfa-reset, user-set-role). ioredis checked:
   a lazy client makes no attempt until `connect()`, then retries as before. Proof: a TCP
   listener on 6399, `REDIS_PORT=6399 pnpm openapi` → 0 connections; control calling
   `connectMainRedis()` → 3. `src/database/redis-lazy.spec.ts` added. Before the fix, my runs of
   the script in this worktree (no `.env`) connected to the default 127.0.0.1:6379 (no command
   sent: health pings only when unhealthy).
4. **multipart file list could drift (MINOR): fixed.** `multipartContract<Fields, Response>()
(method, path, files)`: the const tuple is the single source of the required and optional file
   names (`{ name, optional: true }`); doc `files` is `{ name, required }[]`; OpenAPI requires only
   the required ones; the frontend skips an optional file left out. Type test in
   `define-route.spec.ts` (`@ts-expect-error` for a missing required / an unknown file).

- **Nits: all fixed.** Path params carry `pattern`/`maxLength` exported from
  `parameter-checker.ts`; the middleware map argument is required; `requestBody.required` is false
  when `{}` satisfies the body schema; operation ids spell params as `By<Name>`.

### Evidence after the review fixes

- `make check`: exit 0 on the first run. Backend 330 files / 4590 tests, frontend 150 / 2071,
  landing 6 / 103, shared 177, documentation 51, root scripts 257; bundle graph 864 modules,
  cold start 143.1 / 147.5 KB, drift clean, verify-makefile 67 targets. (No upload-limits flake
  this time.)
- `make test-pg` (throwaway pgvector on 5440 + `REDIS_TEST_URL` on 6390): 86 files / 797 tests,
  0 skipped. `make test-redis` (6390): 26 files / 259 tests, 0 skipped. Containers removed.
- `pnpm docs:build && pnpm docs:verify`: green.
- `REDIS_PORT=6399 pnpm openapi`: 86 paths / 99 operations, validator 0 problems. KB create lists
  201, KB init 202, OAuth callback and support screenshot 302 (with Location, no body), no 200 on
  them; session routes list 503 and (without `allowInRecovery`) 403; path params carry
  `maxLength: 256` and the core's pattern; `POST /notifications/{id}/read` (empty form) has
  `requestBody.required: false`, the avatar upload `true`; operation id
  `post_notifications_ById_read`.

## Notes for Next Session

- Review fixes pushed; the PR stays a draft. The last commit (archive move) is not made.
- The api-playground repo keeps a copy of `routes-doc.v1.json`: refresh it there (additive).
