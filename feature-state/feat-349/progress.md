# feat-349: drop the duplicate lint pass and the duplicate CI unit-test run

Owner: Blazheiko. Branch: `chore/feat-349-dedupe-checks`. Registry: #1112.

## Current state

Implemented; local checks and both Actions runs of the changed `ci.yml` done. Status: review.

## Changes

- `package.json`: `lint` is `eslint .` (was `eslint . && pnpm -r --if-present lint:check`). New
  `test:scripts` (the `node --test` part of `test`) and `test:rest` (`pnpm -r test` without backend,
  frontend and shared, plus `test:scripts`). Package `lint:check` scripts kept.
- `Makefile`: `check: check-static test`; `check-static` holds every former `check` step but `test`.
  Locally `make check` runs the same steps in the same order.
- `.github/workflows/ci.yml` (`quality`): `make check-static`, then Coverage (backend), Coverage
  (frontend), Coverage (shared) and Tests (other packages) (`pnpm test:rest`), each with
  `!cancelled() && steps.check.outcome == 'success'`, so a failure in one does not skip the others.
- Docs (both locales): `reference/make.md`, `reference/scripts.md`, `backend/testing.md`,
  `backend/deployment.md`; `AGENTS.md` (what the CI `quality` job runs).

## Out of scope (measured 2026-12-05, not worth new build scripts)

- `make init` runs `vue-tsc` again inside `make build`: frontend `type-check` 10 s, landing 2 s,
  api-playground 2 s (~14 s, session start only); the extra `shared` builds are incremental (~0 s).
- `check-bundle-graph` and `check-cold-start` each build the frontend in memory: 4.7 s and 3.8 s;
  merging them would save ~4 s.

## Evidence of Completion

- Baseline `./init.sh` on `origin/dev` (f44c7094): green, backend 4140, frontend 1882, shared 168,
  landing 103, api-playground 129, documentation 26, scripts 140.
- Root `eslint .` already covers the Vue packages: 1446 files, of them frontend 407, landing 35,
  api-playground 56 (109 `.vue`), 0 errors.
- Lint control: `v-for` without `:key` added to
  `packages/frontend/src/components/AiDisclosureBanner.vue` -> `pnpm lint` exit 1,
  `vue/require-v-for-key` error; file restored.
- Lint timing, alternating pairs on a loaded machine (another project's `tsc`, load ~10-20), CPU =
  user+sys: old `eslint . && pnpm -r --if-present lint:check` 94 s / 178 s CPU, 95 s / 191 s CPU;
  new `eslint .` 66 s / 123 s CPU, 80 s / 147 s CPU (~ -50 s CPU, ~27 %). On an idle machine the
  removed `lint:check` pass alone took frontend 26.6 s + landing 6.1 s + api-playground 5.8 s.
- `pnpm -r --filter '!backend' --filter '!frontend' --filter '!shared'` selects landing,
  api-playground, documentation.
- `make check` green 2026-12-05 (153 s): backend 4140, frontend 1882, shared 168, landing 103,
  api-playground 129, documentation 26, scripts 140.
- GitHub Actions (`gh workflow run ci.yml --ref chore/feat-349-dedupe-checks`):
    - green run on 013d939b: https://github.com/Blazheiko/vibe-template/actions/runs/47519865530 —
      quality, e2e, e2e-live success. `quality` 4m48s (check-static 2m19s, Coverage backend 1m28s,
      frontend 37s, shared 3s, Tests (other packages) 5s); before, on `main`: 8m42s (run
      47333952677), 8m44s (47325804427), 9m01s (47129663125).
    - failure scenario, temporary commit 2ad698ca (a failing test appended to
      `prompt-controller.spec.ts`, dropped from the branch by a force-push afterwards):
      https://github.com/Blazheiko/vibe-template/actions/runs/47520766461 — quality failure;
      make check-static success, Coverage (backend) failure (`feat-349 forced failure`), Coverage
      (frontend), Coverage (shared), Tests (other packages) success. The run was cancelled after the
      quality job (e2e jobs not needed for this scenario).

- Review (COMMENT, 2 x P3, docs only): `reference/toolchain.md` and the frontend `lint:check` row of
  `reference/scripts.md` still described the removed second pass; the `ci.yml` row of
  `backend/testing.md` still showed `test` then `test:coverage`. Fixed in both locales.
  `pnpm docs:build` + `pnpm docs:verify` (verify-dist: all checks passed) and `pnpm format:check`
  green 2026-12-05.

## Golden path

`make check` locally unchanged in steps and order; `make check-static` runs all but the unit tests.

## Notes for Next Session

- Implementation PR to `dev` open; after the merge: "Mark feat-349 done" PR (evidence, delete this directory).
