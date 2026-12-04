# feat-341 — forbid `.only`, lint test files, `console.error` guard pilot (testing analysis 3.5, 3.9)

Plan: `docs/plan/testing-improvements-tasks.md` → feat-341. Analysis: `docs/testing-analysis-2026-12-03.md` 3.5 and 3.9. Input for T6: the stderr inventory in the `evidence` of feat-338.

## State

T2–T8 done. Waiting for `make check` (coordinator), then review.

## Files modified

- `package.json`, `pnpm-lock.yaml` — root devDependency `@vitest/eslint-plugin` `^1.6.28` (the frontend's specifier, so one version in the lockfile; the shared snapshot of the plugin now resolves its `vitest` peer with the root `@types/node` 24).
- `packages/{backend,frontend,landing,api-playground}/package.json` — `"test": "vitest run --allowOnly=false"`. Vitest configs and watch scripts (`test:watch`, `test:unit`) unchanged.
- `eslint.config.ts` — block for `packages/backend/**/*.{spec,test}.ts` (unit, `*.pg.test.ts`, `*.redis.test.ts`): `vitest/no-focused-tests: error`, `no-disabled-tests: warn`, `expect-expect: error` (`assertFunctionNames: ['expect', 'expect*', 'expectTypeOf']`), `no-identical-title: error`; `no-conditional-expect` off (see T5).
- `packages/landing/eslint.config.ts` (`src/**/__tests__/**`, `build/**/__tests__/**`), `packages/api-playground/eslint.config.ts` (`src/**/__tests__/**`) — the same rules, plus `no-conditional-expect: error`.
- `packages/backend/src/app/scheduler/scheduler-shutdown.pg.test.ts` (`scenario` → `expectShutdownScenario`), `packages/backend/src/app/services/auth/mfa/mfa-sign-in-http.pg.test.ts` (`confirmedParallelSignIn` → `expectConfirmedParallelSignIn`) — assertion helpers renamed so `expect-expect` sees them.
- `packages/api-playground/src/__tests__/console-error-guard.ts` (new), `packages/api-playground/vitest.config.ts` (`setupFiles`) — the guard.
- `packages/backend/src/openapi/` — deleted (`schemas.ts`, `spec.ts`).
- `packages/backend/README.md`, `documentation/{,en/}guide/project-structure.md`, `documentation/{,en/}backend/index.md`, `documentation/{,en/}backend/routing.md` — references to `src/openapi` removed.
- `documentation/{,en/}backend/testing.md` — sections "Заборона `.only` і лінт тестів" / "Forbidden `.only` and test lint" and "Неочікуваний `console.error` в api-playground" / "Unexpected `console.error` in api-playground"; the `test` script commands.
- `documentation/{,en/}reference/scripts.md`, `documentation/{,en/}playground/index.md` — the `test` script commands.
- `feature-state/feat-341/progress.md` — this file.

## T2 · `--allowOnly=false` (control)

Temporary `it.only`, then `pnpm --filter <pkg> test` (reverted after each):

- api-playground (whole package, `api-path.spec.ts`): **fails**, `Error: [Vitest] Unexpected .only modifier. Remove it or pass --allowOnly argument to bypass this error`; `Test Files 1 failed | 10 passed (11)`, `Tests 1 failed | 113 passed | 8 skipped (122)`, exit 1.
- backend (`pnpm --filter backend test src/database/sql-logging.spec.ts`): **fails**, same error, `Tests 1 failed | 1 skipped (2)`, exit 1.
- landing (`build/__tests__/urls.spec.ts`): **fails**, same error, `Tests 1 failed | 28 skipped (29)`, exit 1.
- frontend (`src/__tests__/vite-theme-boot.spec.ts`): **fails**, same error, `Tests 1 failed | 1 skipped (2)`, exit 1.
- Watch mode keeps `.only`: `npx vitest --watch src/utils/__tests__/api-path.spec.ts` in api-playground with the same `it.only` → `DEV v5.0.5`, `Tests 1 passed | 8 skipped (9)`, `PASS Waiting for file changes...` (process still running after 6 s, then killed). Vitest 5.0.5 CLI help: `--allowOnly  Allow tests and suites that are marked as only (default: !process.env.CI)`.

## T3 · `no-focused-tests` (control)

Playwright coverage: frontend `eslint.config.ts` already applies `flat/recommended` (`playwright/no-focused-test: error`) to `e2e/**/*.{test,spec}.*` and `e2e-*/**/*.{test,spec}.*`, which covers `e2e`, `e2e-csp`, `e2e-live`, `e2e-security`, `e2e-stale-build`, `e2e-visual`; every test file there is `*.spec.ts` (the rest are fixtures, helpers, `tsconfig.json`, `cdn-stub.mjs`). Landing applies it to `e2e/**/*.ts`. No gap; no change. Frontend unit tests: all `*.spec.ts` live under `src/**/__tests__/`, covered by `pluginVitest.configs.recommended` (`no-focused-tests: error`).

Control: a temporary `.only` in 7 files at once, one `pnpm lint` (reverted after):

```
packages/api-playground/src/utils/__tests__/api-path.spec.ts
  15:8  error  Focused tests are not allowed  vitest/no-focused-tests
packages/backend/src/database/harness.pg.test.ts
  20:8  error  Focused tests are not allowed  vitest/no-focused-tests
packages/backend/src/database/redis-main.redis.test.ts
  146:8  error  Focused tests are not allowed  vitest/no-focused-tests
packages/backend/src/database/sql-logging.spec.ts
  9:8  error  Focused tests are not allowed  vitest/no-focused-tests
packages/frontend/e2e-live/account-profile.spec.ts
  81:6  error  Unexpected focused test  playwright/no-focused-test
packages/landing/build/__tests__/urls.spec.ts
  12:8  error  Focused tests are not allowed  vitest/no-focused-tests
packages/landing/e2e/landing.spec.ts
  22:14  error  Unexpected focused test  playwright/no-focused-test
✖ 10 problems (7 errors, 3 warnings)
ELIFECYCLE  Command failed with exit code 1.
```

Every file is reported (the 3 warnings are pre-existing Playwright warnings in `e2e/mock/`).

## T4 · `skip` policy

- `describe.skipIf` / `it.skipIf` is used in 95 backend files (the PG and Redis suites without their service). With `vitest/no-disabled-tests` on, the backend lint reported 0 warnings: the rule does not flag `skipIf`. `no-focused-tests` does not either.
- Decision: `vitest/no-disabled-tests: warn` in backend, landing and api-playground (frontend already has `warn` from `recommended`). A `.skip` / `.todo` is legitimate sometimes (the frontend has one `playwright/no-skipped-test` disable with a reason), so it shows in the lint output without failing `make check`; today there are 0 reports.

## T5 · Other rules (counted as `warn`)

| Rule                           | backend                                                                                                                                     | landing | api-playground | frontend                           |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- | ------- | -------------- | ---------------------------------- |
| `vitest/expect-expect`         | 28 in 9 files (default options); 4 in 2 files with `assertFunctionNames: ['expect', 'expect*', 'expectTypeOf']`; 0 after renaming 2 helpers | 0       | 0              | 0 (already `error`, `recommended`) |
| `vitest/no-identical-title`    | 0                                                                                                                                           | 0       | 0              | 0 (already `error`)                |
| `vitest/no-conditional-expect` | 174 in 43 files                                                                                                                             | 0       | 0              | 0 (already `error`)                |
| `vitest/no-disabled-tests`     | 0                                                                                                                                           | 0       | 0              | 0 (already `warn`)                 |

The 28 `expect-expect` reports were tests whose assertions sit in helpers (`expectError`, `expect413`, `expectTypeOf`, `scenario`, `confirmedParallelSignIn`). The option `expect*` covers the first ones; the last two were renamed to `expect…`.

Enabled as `error`: `expect-expect` and `no-identical-title` everywhere; `no-conditional-expect` in landing and api-playground.

**Proposal (not done):** `vitest/no-conditional-expect` for backend — 174 reports in 43 files, by a rough look at the context about 113 are `expect` inside an `if` that narrows a `Result` (`.ok`, `_tag`), about 53 inside other `if`s, a few in `catch`; needs a helper (for example `expectOk` / `expectErr` that narrow) and a pass over 43 files, a separate feature.

## T6 · `console.error` guard pilot (api-playground)

`src/__tests__/console-error-guard.ts` via `setupFiles`: `beforeEach` sets `console.error` to its own function (not `vi.spyOn`) that records the calls; `afterEach` throws `Unexpected console.error (N)` with the formatted calls unless the test called `allowConsoleError()`; `afterAll` restores the original. A test's own `vi.spyOn(console, 'error').mockImplementation(...)` wraps the guard, so its calls never reach it, and `vi.restoreAllMocks()` puts the guard back. `unhandledRejection` is not handled (Vitest already fails the run). The file lives in `src/__tests__/` so `tsconfig.vitest.json` types it and Vitest does not collect it (not `*.spec.ts`).

Control (a temporary `zz-guard-control.spec.ts`, deleted after), `vitest run --allowOnly=false`:

| Case                                                                     | Expected | Result                                               |
| ------------------------------------------------------------------------ | -------- | ---------------------------------------------------- |
| C1 unexpected `console.error`                                            | fail     | **failed**: `Unexpected console.error (1) … boom C1` |
| C2 `allowConsoleError()`, asserts 1 recorded call                        | pass     | passed                                               |
| C3 own `vi.spyOn(console, 'error').mockImplementation()`                 | pass     | passed                                               |
| C4 `vi.restoreAllMocks()` in the spec's `afterEach` + an unexpected call | fail     | **failed**: `… boom C4`                              |
| C5 the same with a pass-through spy (no `mockImplementation`)            | fail     | **failed**: `… boom C5`                              |
| C6 clean test after them                                                 | pass     | passed                                               |

`Tests 3 failed | 3 passed (6)`.

Existing cases: the feat-338 inventory lists none in api-playground (clean after its fix). With the guard the package is green: `Test Files 11 passed (11)`, `Tests 122 passed (122)`. Its specs that expect `console.error` already use `vi.spyOn(...).mockImplementation()` (`useLoadTest`, `ws-request-errors`, `useWebSocketConnection`, `api-settings`, `base-api`).

**Proposal (frontend):** the same guard, run once temporarily as frontend `setupFiles` (reverted): `Test Files 131 passed (131)`, `Tests 1871 passed (1871)`, **0** unexpected `console.error` (a sanity spec calling `console.error` did fail under it). So it can be enabled with no fixes. It does not catch the only noise of feat-338's inventory: the 61 `[Vue warn]: Failed to resolve component: router-link` in 13 tests of `AdminKnowledgeBaseView.spec.ts` go to `console.warn`. Fixing those means a `RouterLink` stub in that spec; guarding `console.warn` too (or `app.config.warnHandler`) is a separate decision.

## T7 · `packages/backend/src/openapi/`

`schemas.ts` (one commented-out import) and `spec.ts` (empty) deleted. `git grep` for `openapi`: no import, no `tsconfig*`, ESLint config, Makefile, Dockerfile or workflow reference. References in docs removed: `packages/backend/README.md` (tree line "generated OpenAPI spec"), `documentation/{,en/}guide/project-structure.md`, `documentation/{,en/}backend/index.md` (table row and tree line), `documentation/{,en/}backend/routing.md` (the sentence about the stubs; the "OpenAPI is not used" note stays). `docs/` (analysis and plans) keep their historical mentions.

## Decisions

- `@vitest/eslint-plugin` pinned `^1.6.28`, the same specifier as the frontend (the root devDependencies use carets except `globals` and `typescript`).
- Landing and api-playground import the plugin from the root devDependency (Node resolution walks up to the root `node_modules`); no per-package dependency.
- Selective rules for backend, landing and api-playground instead of the whole `recommended` preset: the preset brings more rules than the plan's inventory; the frontend keeps its preset.
- `make check` composition unchanged (`lint` and `test` were already in it), so `AGENTS.md` is not updated.

## Evidence of Completion

- T2 control: see above; each of backend, frontend, landing, api-playground fails with `Unexpected .only modifier`; watch mode keeps `.only`.
- T3 control: `pnpm lint` exit 1 with all 7 temporary `.only` reported (unit, PG, Redis, frontend e2e-live, landing e2e, landing and api-playground Vitest).
- T6 control: C1, C4, C5 fail, C2, C3, C6 pass.
- `pnpm lint` (final tree): exit 0; 0 errors, only the 3 pre-existing Playwright warnings in `frontend/e2e/mock/`
- `pnpm --filter backend typecheck`, `pnpm --filter landing typecheck`, `pnpm --filter api-playground typecheck`: exit 0
- `pnpm --filter api-playground test`: `Test Files 11 passed (11)`, `Tests 122 passed (122)`.
- `pnpm --filter landing test`: `Test Files 6 passed (6)`, `Tests 103 passed (103)`.
- The PG files with renamed helpers were not run (no `PG_TEST_URL` here); the change is a rename covered by typecheck and lint.
- `pnpm docs:build && pnpm docs:verify`: `verify-dist: all checks passed`.
- `prettier --check` on the changed files: clean.
- `make check` (2026-12-04, coordinator, after merging origin/dev): exit 0; backend 4140 passed, frontend 1871, shared 168, landing 103, api-playground 122, documentation 26, scripts 138. PG files with the renamed helpers (`scheduler-shutdown.pg.test.ts`, `mfa-sign-in-http.pg.test.ts`): 2 files, 59 executed, 0 skipped.
- Manual verification: not applicable (tooling and test-only change).

## Notes for Next Session

After `make check`: set `review`, PR into `dev`. On "Mark feat-341 done", move the T2/T3/T6 control results and the proposals (backend `no-conditional-expect`, frontend guard) into `evidence`.
