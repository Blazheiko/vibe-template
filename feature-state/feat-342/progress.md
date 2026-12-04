# feat-342 — coverage: re-measure, decide on thresholds

Plan: `docs/plan/testing-improvements-tasks.md` (feat-342, T2–T7), analysis 3.4.

## State

T2–T7 done; `make check` pending (coordinator runs it serially). Then PR into `dev`, `review`.

## Files modified

- `packages/backend/vitest.config.ts` — `test.coverage`: `provider: 'v8'`, `include: ['src/**/*.ts']`, `exclude` (tests, `__tests__/`, `src/test-support/`, `*.d.ts`, `src/drizzle/migrations/`, the three pure re-export barrels `app/repositories/index.ts`, `app/transformers/index.ts`, `vendor/constants/index.ts`), `thresholds`.
- `packages/backend/vitest.pg.config.ts`, `vitest.redis.config.ts` — inherit the coverage block, own `reportsDirectory` (`coverage-pg`, `coverage-redis`), `thresholds: {}` (no check).
- `packages/frontend/vitest.config.ts` — `test.coverage`: `provider: 'v8'`, `include: ['src/**/*.{ts,vue}']`, `exclude`, `thresholds`.
- `packages/shared/package.json` — `test:coverage` (`node --test --experimental-test-coverage --test-coverage-include='dist/**/*.js'`), baseline only.
- `.gitignore`, `.prettierignore`, `.dockerignore`, `eslint.config.ts` — `coverage-pg/`, `coverage-redis/` ignored.
- `documentation/backend/testing.md`, `documentation/reference/scripts.md`, `documentation/reference/make.md` and the `en/` twins — baselines, method, thresholds and where they apply, PG/Redis coverage, shared script.

Reporters stay in the CLI scripts (`text-summary`, `html`); the CI artifact paths (`packages/{backend,frontend}/coverage/`) are unchanged.

Barrels: of the nine `index.ts` files under `backend/src` and `frontend/src`, only those three contain nothing but `export … from` (checked with the TypeScript AST); the others have own code and stay in.

## T2 — historical baseline (files loaded by tests, before the change)

| Package  | Statements          | Branches           | Functions          | Lines               |
| -------- | ------------------- | ------------------ | ------------------ | ------------------- |
| backend  | 73.68% (9437/12807) | 69.28% (5853/8448) | 67.66% (1678/2480) | 75.39% (8671/11501) |
| frontend | 78.22% (5815/7434)  | 72.86% (3561/4887) | 75.40% (1318/1748) | 78.90% (5335/6761)  |

## T4 — new baselines (`include` = whole `src/`), 2026-12-03

| Package  | Statements          | Branches           | Functions          | Lines               |
| -------- | ------------------- | ------------------ | ------------------ | ------------------- |
| backend  | 71.14% (9265/13023) | 68.15% (5803/8515) | 65.00% (1633/2512) | 72.75% (8518/11707) |
| frontend | 73.52% (5428/7383)  | 68.17% (3374/4949) | 70.09% (1226/1749) | 74.12% (4992/6735)  |

Frontend has fewer statements than before although every file is now included: the old run most likely also counted non-spec helpers under `__tests__/` and similar files that are now excluded (not itemised), which outweighed the newly added unloaded files. Backend lines vary by ±1 line between runs (8517/8518).

**shared** (`pnpm --filter shared test:coverage`, Node built-in coverage over `dist/`): 168 tests passed; lines 99.63%, branches 96.98%, functions 97.22%. Node's coverage has no "all files" option, so this counts only the files the tests loaded (121 of 128 `dist/*.js` rows; missing e.g. `prompt-test.js`, `test-push.js`). Baseline only: `make coverage` and CI do not run `shared`, so no threshold in this feature.

**Backend PG** (`PG_TEST_URL=postgres://postgres:postgres@127.0.0.1:5432/postgres REDIS_TEST_URL=redis://127.0.0.1:6379/15 pnpm --filter backend test:pg --coverage --coverage.reporter=text-summary --coverage.reporter=json-summary`): 72 files, **731 tests executed, 0 skipped**, 201 s. Statements 61.71%, branches 52.71%, functions 64.92%, lines 64.08% (whole backend `src/`).

**Backend Redis** (`REDIS_TEST_URL=redis://127.0.0.1:6379/15 pnpm --filter backend test:redis --coverage …`): 22 files, **257 tests executed, 0 skipped**, 32 s. Statements 22.11%, branches 16.40%, functions 22.05%, lines 22.75%.

### Branch coverage of the critical modules (separate reports, not merged)

| Module                                                                     | Unit             | PG               | Redis            |
| -------------------------------------------------------------------------- | ---------------- | ---------------- | ---------------- |
| rate-limit (`src/vendor/utils/rate-limit/**`, `database/redis-rate-limit`) | 91.67% (143/156) | 52.56% (82/156)  | 23.08% (36/156)  |
| mfa (`src/app/services/auth/mfa/**`)                                       | 18.38% (170/925) | 77.62% (718/925) | 12.54% (116/925) |
| scheduler leases (`scheduler/job-lease.ts`, `shared/redis-lease.ts`)       | 95.83% (23/24)   | 45.83% (11/24)   | 83.33% (20/24)   |
| csrf-guard (`middlewares/csrf-guard.ts`)                                   | 97.73% (43/44)   | 52.27% (23/44)   | 79.55% (35/44)   |

Notable files: `mfa-sign-in.ts` 0% unit / 82.08% PG (197/240); `totp-service.ts` 0% / 73.61% (106/144); `passkey-service.ts` 0% / 74.79% (92/123); `step-up.ts` 0% / 62.50% (50/80); `redis-lease.ts` 95% unit / 80% Redis; `rate-limit-store.ts` 88.67% unit / 45.28% Redis.

Conclusion for T6: per-directory thresholds are not introduced. A unit-only threshold on `mfa` would measure 18% for a module that the PG suite covers at 78%; meaningful per-directory gates need either a merged report or thresholds on the PG run, which is a separate proposal. `rate-limit`, leases and `csrf-guard` are already above 90% on branches in the unit run.

## T5 — decision on thresholds (owner)

Option (b): thresholds apply only to the coverage run — `test:coverage` / `make coverage` and the Coverage step of the CI `quality` job, i.e. on the release PR `dev` → `main`. Coverage is **not** added to `make check`. Cost of the coverage run measured here: `make coverage` 73 s wall (backend ~40–110 s depending on cache warmth, the first cold run 110 s; frontend 22–29 s); shared 2 s; PG 201 s; Redis 32 s.

## T6 — thresholds

Global, 2–3 points below the new baselines (statements / branches / functions / lines):

- backend: 69 / 66 / 63 / 70 (baseline 71.14 / 68.15 / 65.00 / 72.75)
- frontend: 71 / 66 / 68 / 72 (baseline 73.52 / 68.17 / 70.09 / 74.12)

PG and Redis runs: `thresholds: {}` (no check).

Control:

- `make coverage` with the real thresholds: exit 0 (backend 275 files / 4130 tests, frontend 131 / 1871).
- backend `lines: 99` → `make coverage` exit 2: `ERROR: Coverage for lines (72.75%) does not meet global threshold (99%)`, `make: *** [coverage] Error 1`. Reverted.
- frontend `lines: 99` → `make coverage` exit 2: `ERROR: Coverage for lines (74.12%) does not meet global threshold (99%)`. Reverted.
- backend `lines: 99` with a plain `vitest run src/app/middlewares/csrf-guard.spec.ts` (what `make check` does, no `--coverage`): exit 0, 29 passed — thresholds are not checked outside the coverage run. Reverted.
- `test:redis --coverage` with `thresholds: {}`: exit 0.

## Evidence of Completion

- `make check` (2026-12-04, coordinator): exit 0; backend 4130 passed, frontend 1871, shared 168, landing 103, api-playground 122, documentation 26, scripts 133.
- `make coverage`: exit 0 (numbers above).
- `make test-pg` equivalent with coverage: 731 executed, 0 skipped; `make test-redis` equivalent with coverage: 257 executed, 0 skipped (commands above).
- `pnpm --filter backend typecheck`, `pnpm --filter frontend typecheck`: exit 0. ESLint on the changed configs: clean. Prettier on changed files: clean.
- `pnpm docs:build && pnpm docs:verify`: build complete, `verify-dist: all checks passed`.
- Manual verification: not applicable (test tooling and docs only).

## Notes for Next Session

Coordinator: `make check`, then PR into `dev` and `review`; after merge, "Mark feat-342 done". Raise baselines and thresholds after any noticeable coverage gain (ratchet).
