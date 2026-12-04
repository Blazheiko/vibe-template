# feat-344 · Review fixes of the testing improvements

## State

Done; all five review findings fixed and verified. Branch `fix/feat-344-testing-review-fixes`.

## Findings and fixes

1. **feat-339, stale live report.** `scripts/live-e2e.mjs` removes `playwright-report/<suite>/` and
   `test-results/<suite>/` of the three suites at start (`clearSuiteOutput`), so a skipped suite
   leaves no report of an earlier run. Mock e2e output is untouched.
2. **feat-339 CI, `build-prefix` after a failed setup.** Its condition is now
   `!cancelled() && (steps.build.outcome == 'success' || steps.build.outcome == 'failure')`: it runs
   whenever the base build ran (whatever its result), not after a failed install/setup step.
3. **feat-341, guard misses suite-level hooks.** The guard is installed when the setup file loads;
   calls outside a test (spec `beforeAll` / `afterAll`) fail the file in the setup `afterAll`, which
   runs after the spec's own. `allowConsoleError()` from a suite-level hook allows the file's
   calls. The rules moved to `console-error-guard-state.ts` with a permanent test (7 cases).
4. **feat-342, backend threshold hides frontend coverage.** `Coverage (backend)` and
   `Coverage (frontend)` are separate steps; the frontend one runs on
   `!cancelled() && steps.check.outcome == 'success'`. The job stays red on any failed threshold.
5. **feat-343, duplicate directive.** 7 specs (`build-timestamp`, `design-tokens`, `legacy-styles`,
   `pwa-images`, `vite-backend`, `vite-product`, `vite-targets` under `frontend/src/__tests__/`)
   already ran in node and got a second `// @vitest-environment node` line; removed. feat-343 moved
   40 specs, not 47 (its evidence is corrected in the "Mark feat-344 done" PR).

## Files modified

- `scripts/live-e2e.mjs`, `scripts/live-e2e.test.mjs`
- `.github/workflows/ci.yml`
- `packages/api-playground/src/__tests__/console-error-guard.ts`,
  `console-error-guard-state.ts` (new), `console-error-guard-state.spec.ts` (new)
- 7 frontend specs (duplicate line)
- `documentation/backend/testing.md`, `documentation/en/backend/testing.md`

## Evidence of Completion

- `make check` (2026-12-04, at `cd819afd`): exit 0; `No schema drift`; backend 4140 passed,
  frontend 1871, shared 168, landing 103, api-playground 129, documentation 26, scripts 140.
- `node --test scripts/live-e2e.test.mjs`: 7 passed (2 new: `clearSuiteOutput`, `SUITES`).
- Runner end to end with a fake `pnpm` that fails every step and an old
  `playwright-report/live/index.html`: summary build failure, live / live-passkey / live-prefix
  skipped, exit 1, `playwright-report/live` removed.
- Guard control (temporary specs, removed): `console.error` in `beforeAll` → exit 1, in `afterAll` →
  exit 1 ("Unexpected console.error outside the tests"); allowed in `beforeAll` → exit 0; in a test:
  unexpected fails, `allowConsoleError()` and an own spy pass, `vi.restoreAllMocks()` in
  `afterEach` does not hide it. `pnpm --filter api-playground test`: 12 files, 129 passed.
- Manual `ci.yml` runs on the branch (AGENTS.md, workflow changes); temporary commits removed:
    - Control A, backend `lines: 99` + `exit 1` step before the e2e-live build:
      https://github.com/Blazheiko/vibe-template/actions/runs/47294217015 — quality: make check
      success, Coverage (backend) failure, Coverage (frontend) success, artifact `coverage` holds
      `backend/coverage` and `frontend/coverage`, job red; e2e-live: setup failure, Build, both
      suites, Build with API prefix and the prefix suite skipped, job red.
    - Control B, `exit 1` as the base Build:
      https://github.com/Blazheiko/vibe-template/actions/runs/47296076885 — Build failure, live and
      passkey skipped, Build with API prefix success, prefix suite success, artifacts `coverage`,
      `playwright-live-prefix-report`, job red.
    - Clean: https://github.com/Blazheiko/vibe-template/actions/runs/47297402197 — run success
      (quality, e2e, e2e-live), both coverage steps success, artifacts `playwright-live-report`,
      `playwright-live-passkey-report`, `playwright-live-prefix-report`, `coverage`.
- `pnpm docs:build && pnpm docs:verify`: all checks passed.
