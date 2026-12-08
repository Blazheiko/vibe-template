# feat-374 progress

Ф3 of `docs/plan/template-simplification-plan.md`: `support` moved to `app/features/support/` in
the new route syntax. Branch `refactor/feat-374-features-support` (solo mode).

## Current state

Implemented; PR open for review (the "Close feat-374" archive commit comes after review).

## Baseline

`./init.sh` on the start commit: exit 0 (backend 282 files / 4210 tests, frontend 2020, landing
103, api-playground 129, shared 168, documentation 34). The `ENOTEMPTY` vitest-cache race did not
occur this time.

## Scope

The `support` HTTP group had three routes (`supportContracts.history`, `deleteHistory`,
`screenshot`; `session_web`, `csrf_guard`, `auth_guard`; no rate limit). `knowledgeBaseContracts`
is not in that group: its eleven routes are three `admin` groups (`can:kb.read` list/get/
initStatus, `can:kb.write` create/update/remove/uploadScreenshot/removeScreenshot/reindex,
`can:kb.manage` reindexAll/startInit). They move too: the registry file `knowledge-base.ts` goes
only when every KB route has its schemas next to it, the screenshot route of `support` and the KB
admin share `knowledgeBaseService`, and Ф4 names `support (chat, KB, pgvector)` as one module.

## What moved (app/features/support/)

- `support-controller.ts` (from `controllers/http/support/`) and
  `admin-knowledge-base-controller.ts` (from `controllers/http/admin/`): handlers are
  `(context, userId)`; the three `requireUserId` + `unauthorized()` blocks are gone.
- Every file of `services/support/` (services, `support-budget.ts` and `support-inflight-lock.ts`
  as helpers, and all their tests) and of `repositories/support/` (both repositories and their PG
  tests). The repositories leave the `app/repositories` barrel (with `SupportChatRow`, `KbRow`,
  `KbArticleRow`, `KbSearchResult`, `KbListOptions`); the feature imports them directly.
- `routes.ts`: four `authenticatedGroup`s in the old order (support, then KB read/edit/bulk with
  `permissions`), each route with its schemas; `routes/contract-schemas/support.ts` and
  `knowledge-base.ts` and their registry entries are deleted.
- `index.ts`: `supportService`, used by the WS chat handlers.

## Kept in place

- `controllers/ws/support-controller.ts`, `routes/ws-routes.ts`, the `supportWsSchemas` registry
  entry: WS contracts are Ф2 step 4. The WS controller imports `supportService` through
  `features/support/index.ts`.
- `controllers/http/ai/usage/llm-usage-controller.ts` (`admin` "Support AI usage") and
  `services/ai/**` (providers, embedding adapter, usage, budget): the `ai` module, shared with
  prompts.
- `config/support.ts`, `database/schema.ts`, `database/embedding-dimensions.ts`, migrations,
  `docs/support-knowledge-base`: Ф4 work (module config, migrations, pgvector).
- No scheduler job or seed belongs to support.

## Notes

- Tests outside the feature (`storage-object-replacement.pg`, `admin-audit-events-http.pg`,
  `admin-user-role-http.pg`, `staff-passkey-mode-http.pg`, `entity-id-inputs.spec`) import or mock
  feature files directly (tests are outside the layering rules, as in feat-373).
- Route table: a dump of `routesHandler(httpRoutes)` (method, url, middlewares, rate limit, body
  limits, `signedInBeforeBody`, description, order) is identical before and after.
- `eslint.config.ts`: the two `no-conditional-expect` exceptions follow their files, sorted.
- `knowledge-base-init-service.ts` resolves `../../../../../docs/support-knowledge-base/` from its
  folder; `features/support/` has the same depth as `services/support/`, so it resolves to the same
  place as before (this fallback points at `packages/docs/…`, a pre-existing quirk; the
  `process.cwd()` candidate is the one that finds the folder).
- Docs (uk + en): ai, controllers, database, deployment, index, repositories, shared/index,
  storage, testing, websocket (paths); first-endpoint and adding-a-feature snippets (no longer list
  `supportContracts` among the http-routes imports); routing "Plan" warning lists `support`;
  `packages/backend/README.md` (WS controller import).

## Evidence of Completion

- `make check`: exit 0 (backend 282 files / 4210 tests, frontend 2020, landing 103,
  api-playground 129, shared 168, documentation 34; no migration drift; lint 0 errors, the 3
  warnings are the existing ones in frontend e2e).
- `make test-pg` (`PG_TEST_URL=postgres://postgres:postgres@127.0.0.1:5440/postgres`,
  `REDIS_TEST_URL=redis://127.0.0.1:6390`, throwaway `pgvector/pgvector:pg16` and
  `redis:7-alpine` containers, stopped after): 72 files, 731 passed, 0 skipped.
- `make test-redis`: 22 files, 257 passed, 0 skipped.
- `pnpm docs:build && pnpm docs:verify`: passed.
- Golden path: `support-history-http.pg.test.ts` runs the history routes through the real route
  table; `support-chat-admission.pg.test.ts` runs the WS chat through `index.ts`; KB routes through
  `kb-audit.pg`, `admin-audit-events-http.pg`, `storage-object-replacement.pg`,
  `route-permissions.spec` and `upload-limits.spec`; all green.
- Not run: frontend e2e (no frontend change).
