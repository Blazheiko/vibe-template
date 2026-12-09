# feat-398: ai/support module boundary in code

## State

Review. Every checklist item of the "feat-398" section of
`docs/plan/template-simplification-f4-tasks.md` is done (ticked there).

## Scope

The "feat-398" section of `docs/plan/template-simplification-f4-tasks.md`: named module slots at
the assembly points (backend: routes, ws-routes, jobs, seed, startup; frontend: router, menu,
admin pages); `ai` and `support` register through them via their public entries; a boundary rule
that red-flags an import of a module from base code outside the listed assembly points; a file
inventory per module. No behaviour change, no module file deleted.

## What changed

- **Backend module entries** `packages/backend/src/app/modules/ai/` (`index.ts` public entry for
  other modules, `routes.ts`, `jobs.ts`, `startup.ts`, `config.ts`, `seed.ts`, `seed-prompts.ts`
  moved from `db/seed/prompts.ts`) and `app/modules/support/` (`routes.ts`, `ws-routes.ts`,
  `config.ts`).
- **Slots** (`// @module-imports` + `// @module-slot <name>`): `http-routes.ts` (`routes`),
  `ws-routes.ts` (`ws-routes`), `scheduler/jobs/index.ts` (`jobs`), `src/index.ts` (`startup`:
  `promptService.load()` is now `aiModuleStartup()`), `validate-runtime-config.ts` (`config`),
  new `db/seed/module-seeds.ts` (`seed`), `repositories/index.ts` (`repositories`).
- **Seed**: `runSeed` runs the module seeds (`options.modules`) first, in the seed's transaction;
  `SeedStore.insertPromptIfMissing` and `report.prompts` are replaced by `ModuleSeed` /
  `report.modules`; the printed lines are unchanged (`prompt SUPPORT_SYSTEM: inserted`).
- **support → ai** only through `#app/modules/ai/index.js` (6 support files rewired).
- **Frontend** `src/modules/support/index.ts`; slots in `router/index.ts` (`router`,
  `admin-routes`), `menu-items.ts` (`menu-navigation`, `menu-legal`), `admin-pages.ts`
  (`admin-pages`), `useSessionLifecycle.ts` (`session-reset`).
- **Boundary rules**: `layering.spec.ts` "module boundary" (explicit module file lists, explicit
  assembly-point list with the entry of each slot, `requires`, a known-exception list that must
  shrink, anchor check, negative controls); imports through `app/modules/<m>/index.ts` are followed
  by the cross-feature layer rules. Frontend: `src/__tests__/module-boundary.spec.ts`.
- **Inventory**: `docs/plan/template-simplification-f4-inventory.md`.
- **Docs** (uk + en): `backend/architecture.md` (new "Модулі / Modules" section), `database.md`
  (seed, prompt cache), `request-lifecycle.md` (startup step).

## Deviations and notes for feat-399/400

- The backend module entry is one file per slot, not a single `index.ts`: `db:seed` must not load
  the route graph and Redis, `validateRuntimeConfig` (and its spec with `vi.resetModules()`) not
  the adapters. A module's `index.ts` is the entry for other modules.
- Slots `config`, `repositories`, `session-reset` were added beyond the slots the task list names:
  without them base code would import a module outside an assembly point.
- `validate-runtime-config.ts`: the support config check now runs right after the AI checks
  (before readiness/logging/response validation). Only which error is reported first changes, when
  several configurations are broken at once.
- Known exception `app/modules/ai/seed-prompts.ts -> config/support.ts` (the seeded prompts are
  support's fallback texts): feat-400 decides where the default prompts live.
- `AiDisclosureBanner.vue` and `AiPolicy.vue` stay in base for now (legal texts); feat-400 decides.
- Module tables, enums, row ids, `shared` contracts, `utils/api.ts`, locales stay in base files
  (listed in the inventory; feat-399/400).
- Out of scope, not touched: pgvector, migrations, manifests.

## Evidence of Completion

- `./init.sh` baseline on `origin/dev` (3ac9c7af): green (backend 4260, frontend 2034 tests).
- `make check`: exit 0. Format, typecheck, lint (0 errors; 3 pre-existing playwright warnings),
  bundle graph (851 modules, no schema/validator; baseline 850), cold start `/login` 136.3 KB of
  136.7 KB (baseline 136.0 KB), migration drift clean; tests: backend 287 files / 4269 passed,
  frontend 144 / 2039, shared 171, api-playground 129, landing 103, documentation 34, scripts 187;
  0 failed.
- `make test-pg` (own `pgvector/pgvector:pg16` container on 127.0.0.1:55432, throwaway database
  from the global setup) with `REDIS_TEST_URL` (own `redis:7-alpine` on 127.0.0.1:56379): 74 files
  passed, 0 skipped; 735 tests passed (incl. the new `app/modules/ai/seed.pg.test.ts`). Without
  `REDIS_TEST_URL`: 52 passed / 22 skipped files, 458 tests.
- `make test-redis` (same Redis): 22 files, 257 tests passed, 0 skipped.
- `pnpm --filter frontend test:e2e`: projects `mock`, `mock-webkit`, `chromium`, `webkit`, `sentry`:
  367 passed, 1 failed (`mock › install-app-firefox.spec.ts`, which launches Firefox). Firefox
  does not start in this environment ("Could not find profile folder", reproduced with a bare
  `firefox.launch()` outside the suite), so `mock-firefox` (78) and `firefox` (3) did not run here;
  unrelated to the change.
- `pnpm docs:build && pnpm docs:verify`: all checks passed; anchors `#модулі-app-modules` and
  `#modules-app-modules` present in the build.
- Boundary rule red on purpose: an import of `#app/features/support/index.js` added to
  `app/features/main/main-service.ts` failed 2 tests of `layering.spec.ts`; an import of
  `@/stores/support` added to `views/DashboardView.vue` failed 2 tests of
  `module-boundary.spec.ts`; both reverted.
- Golden path by hand (own PG/Redis): `db:create` → `db:migrate` → `db:seed --demo` printed
  `prompt SUPPORT_*: inserted` ×3, the admin and its TOTP; a second `db:seed` printed
  `skipped (already_exists)` ×3. Backend start: `PromptService: loaded 3 prompts`, the scheduler
  ran `llm-prompt-retention`; `/api/support/chat/history`, `/api/prompts`, `/api/admin/usage/text`,
  `/api/admin/usage/stats`, `/api/admin/knowledge-base` answer 401 (registered), an unknown
  `/api/admin/nope` 404. The flattened HTTP (99) and WS (4) route tables and the job list
  (`auth-token-cleanup, llm-prompt-retention, audit-events-retention, notifications-retention`)
  equal those built from the `origin/dev` registries.
- Containers `feat398-pg` and `feat398-redis` removed after the runs.

### Review fixes

- `scheduler.md` (uk + en) "Adding a job" step 2 and `.claude/skills/scheduled-job/SKILL.md`
  step 4: a module's job reaches the registry only through `app/modules/<name>/jobs.ts`, imported
  under `// @module-imports` and spread in `// @module-slot jobs`.
- `ai.md` and `caching-etag.md` (uk + en): `promptService.load()` runs from
  `app/modules/ai/startup.ts` in the `startup` slot of `index.ts`.
- PR body: the e2e result now says 1 failed (`mock › install-app-firefox.spec.ts`), as here.
- Re-run after the fixes (docs and skill only, no code): `pnpm docs:build && pnpm docs:verify`
  passed (anchor `#модулі-app-modules` linked from the scheduler page); `make check` exit 0, the
  same counts as above (backend 287 / 4269, frontend 144 / 2039, shared 171, api-playground 129,
  landing 103, documentation 34, scripts 187; lint 0 errors; bundle graph 851; `/login` 136.3 of
  136.7 KB; no drift). test-pg, test-redis and e2e not re-run: no code changed since those runs.

## Notes for Next Session

Waiting for review; after it, the last commit moves the row to the archive and deletes this folder.
