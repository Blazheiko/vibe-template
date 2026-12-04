# feat-345 · Close the tails of the testing improvements

## State

Implemented and verified locally and in manual `ci.yml` runs; `make check` pending (coordinator).
Branch `chore/feat-345-testing-tails`, implementation commit `fa1a87e1`.

## Changes

1. **Testing page, backend config.** `documentation/backend/testing.md` and its `en` twin no longer
   say the config has no `coverage` section: there are no `setupFiles`, and the `test.coverage`
   section applies only to a `--coverage` run (link to the Coverage section). The backend scripts
   table also lists `test:coverage`, `test:pg` and `test:redis`.
2. **shared coverage gate.** `packages/shared` `test:coverage` adds `--test-coverage-lines=97`,
   `--test-coverage-branches=94`, `--test-coverage-functions=95` (baseline 99.63 / 96.98 / 97.22;
   Node 24.22.2 from `.nvmrc` supports the flags). `make coverage` runs it after backend and
   frontend (target description updated). CI `quality` job: new step `Coverage (shared)` after
   `Coverage (frontend)`, `if: ${{ !cancelled() && steps.check.outcome == 'success' }}`. It writes
   no report file (console only), so the `coverage` artifact is unchanged (backend + frontend).
3. **`--allowOnly=false`** in backend `test:pg`, `test:redis`, `test:coverage` and frontend
   `test:coverage`.
4. **`vitest/no-conditional-expect: error`** for backend tests in the root `eslint.config.ts`
   (its own block), `ignores` = the 43 files with reports today (174 reports), sorted, generated
   from an ESLint JSON run with the rule on; comment: the list only shrinks.

Docs (both locales): `backend/testing.md` (config, scripts table, Coverage, shared, `.only`, lint
rules, CI table), `reference/make.md` (`coverage` row), `reference/scripts.md` (backend and frontend
`test:coverage`, `test:pg`, `test:redis`, shared `test:coverage`).

## Files modified

- `.github/workflows/ci.yml`, `Makefile`, `eslint.config.ts`
- `packages/backend/package.json`, `packages/frontend/package.json`, `packages/shared/package.json`
- `documentation/backend/testing.md`, `documentation/en/backend/testing.md`
- `documentation/reference/make.md`, `documentation/en/reference/make.md`
- `documentation/reference/scripts.md`, `documentation/en/reference/scripts.md`

## Evidence of Completion

- `make check` (2026-12-04, coordinator, after merging origin/dev with feat-346/347): exit 0; backend 4140 passed, frontend 1882, shared 168, landing 103, api-playground 129, documentation 26, scripts 140. An earlier run before the merge failed only the load-sensitive `upload-limits.transport.spec.ts`; the backend suite rerun alone: 4140 passed. `make coverage`: exit 0 (backend 72.47 % lines, frontend 74.1 %, shared 99.63 %). `docs:build` + `docs:verify` pass.
- `make coverage` (2026-12-04): exit 0; backend 276 files, 4140 passed (70.89 / 68.01 / 65 /
  72.47), frontend 131 files, 1871 passed (73.52 / 68.15 / 70.09 / 74.12), shared 168 passed, all
  files 99.63 / 96.98 / 97.22.
- shared threshold control: `--test-coverage-lines=100` in the script →
  `pnpm --filter shared test:coverage` exit 1, `Error: 99.63% line coverage does not meet threshold
of 100%.`; branches=100 and functions=100 by hand → exit 1 each.
- `.only` control (temporary `it.only`, reverted):
    - backend `test:coverage` (`flatten-query.spec.ts`): exit 1, `Unexpected .only modifier`,
      1 failed | 4132 passed | 7 skipped;
    - frontend `test:coverage` (`api-bypass-lint.spec.ts`): exit 1, `Unexpected .only modifier`,
      1 failed | 1856 passed | 14 skipped;
    - `PG_TEST_URL=postgres://postgres:postgres@127.0.0.1:5432/postgres pnpm test:pg
src/database/db-config.pg.test.ts`: exit 1, 1 failed | 5 skipped; clean: exit 0, 6 passed,
      0 skipped;
    - `REDIS_TEST_URL=redis://127.0.0.1:6379/15 pnpm test:redis
src/database/redis-main.redis.test.ts`: exit 1, 1 failed | 12 skipped; clean: exit 0,
      13 passed, 0 skipped.
- Lint control: temporary `packages/backend/src/vendor/utils/zz-conditional-expect-control.spec.ts`
  with `expect` inside `if` → `pnpm lint` exit 1 (`vitest/no-conditional-expect`, 1 error);
  removed → `pnpm lint` exit 0 (existing files pass).
- `make verify-makefile`: 56 targets OK. `prettier --check` on the changed files: clean.
- `pnpm docs:build && pnpm docs:verify`: all checks passed.
- Manual `ci.yml` runs on the branch (AGENTS.md, workflow change); temporary commit removed:
    - Control, shared `--test-coverage-lines=100` (temporary commit `8dea544d`):
      https://github.com/Blazheiko/vibe-template/actions/runs/47312463526 — quality: make check
      success, Coverage (backend) success, Coverage (frontend) success, Coverage (shared) failure (`Error: 99.63% line coverage does not meet threshold of 100%.`),
      upload-artifact success, job failure; e2e success; e2e-live cancelled by the `ci-<ref>`
      concurrency group when the clean run was dispatched (not related to the change).
    - Clean at `fa1a87e1`:
      https://github.com/Blazheiko/vibe-template/actions/runs/47313662071 — run success (quality,
      e2e, e2e-live); Coverage (backend), Coverage (frontend), Coverage (shared) success; artifacts
      `coverage`, `playwright-live-report`, `playwright-live-passkey-report`,
      `playwright-live-prefix-report`.
