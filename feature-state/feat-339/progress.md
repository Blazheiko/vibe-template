# feat-339 — the three live E2E runs are diagnosable

## State

Implementation done (T3–T5, T7 docs). T2 and T6 local scenarios 1 and 2 recorded; CI scenarios 1
and 2 recorded; CI scenario 3 dispatched on the clean branch head (see below). Open: a full green
local `test:e2e:live` (the machine was overloaded, see Notes), `make check` (coordinator).

## Files modified

- `scripts/live-e2e.mjs` — aggregate runner: build → `live` → `live-passkey` → build-prefix →
  `live-prefix`; a suite runs when the build it needs succeeded, even after an earlier suite
  failed; prints a per-step summary; exit 1 if any step failed.
- `scripts/live-e2e.test.mjs` — unit tests of the step logic (run by the root `pnpm test`).
- `packages/frontend/package.json` — `test:e2e:live` = `node ../../scripts/live-e2e.mjs`; new
  `test:e2e:live:build`, `:base`, `:passkey`, `:build-prefix`, `:prefix`.
- `packages/frontend/playwright.live.config.ts` — exported `liveReporter(suite)`: `list` + `html`
  in `playwright-report/<suite>/` (locally and in CI); `playwright.live-passkey.config.ts`,
  `playwright.live-prefix.config.ts` use it (`live-passkey`, `live-prefix`). `outputDir` was
  already distinct (`test-results/<suite>/`).
- `.github/workflows/ci.yml` — job `e2e-live`: steps `build`, `live`, `live-passkey`,
  `build-prefix`, `live-prefix` with the plan's `if:` conditions, no `continue-on-error`; three
  `upload-artifact` steps `if: ${{ !cancelled() }}`, `if-no-files-found: ignore`
  (`playwright-live-report`, `playwright-live-passkey-report`, `playwright-live-prefix-report`);
  job comment on the `webServer` starting DB + server.
- `documentation/backend/testing.md`, `documentation/reference/scripts.md` and `en/` twins.

## T2 · Behaviour before the change (old `&&` chain)

- Scenario 1 (temporary failing spec `e2e-live/zz-temp-fail.spec.ts` in the base suite): base
  suite 1 failed / 47 passed (4.7 m), exit 1; `live-passkey` and `live-prefix` never started.
  Locally no HTML report at all (reporter `list` outside CI); only `test-results/live/`. In CI the
  html reporter wrote to the shared `playwright-report/`, and only `test-results/live/` was
  uploaded, on failure only.
- Preparation failure, unreachable DB (`PGSQL_PORT=5999`): fails in `webServer` at `db:create`:
  `[WebServer] Failed to create database: Error: connect ECONNREFUSED 127.0.0.1:5999` then
  `Error: Process from config.webServer was not able to start. Exit code: 1`, exit 1, no suite ran.
- Preparation failure, migration (seen by accident: the shared local `vibe_e2e_live` database had
  been migrated by another project): only `Error: Process from config.webServer was not able to
start. Exit code: 1` — the `drizzle-kit migrate` error (`CREATE INDEX
"email_link_verifications_expires_at_idx"` already exists) goes to stdout, which Playwright does
  not show; visible only by running `db:migrate` by hand. Documented in `testing.md`.

## T6 · Local, through `pnpm --filter frontend test:e2e:live` (new runner)

Local runs used an isolated temporary PostgreSQL 17 cluster on port 5433 (`PGSQL_PORT=5433`), not
the shared one on 5432 (whose `vibe_e2e_live` belongs to another project's migrations).

- Scenario 1 (temporary failing base spec): summary `build success, live failure, live-passkey
success (3 passed), build-prefix success, live-prefix failure`, exit 1; reports in
  `playwright-report/{live,live-passkey,live-prefix}/`, `test-results/{live,live-passkey,live-prefix}/`.
  The `live-prefix` failure was not deliberate: `mfa-continuation.spec.ts:81` got `503` instead of
  `200` on registration (`support.ts:277`); rerunning `test:e2e:live:prefix` alone: 3 passed.
  Flaky first request after the server start — was hidden before, since the chain never reached
  `live-prefix` after a base failure. Proposed follow-up, not fixed here.
- Scenario 2 (temporary `exit 1` in `test:e2e:live:build`): summary `build failure, live skipped,
live-passkey skipped, build-prefix success, live-prefix success (3 passed)`, exit 1; only
  `playwright-report/live-prefix/` and `test-results/live-prefix/` exist.
- `node --test scripts/live-e2e.test.mjs`: 5 passed.

## T6 · CI (`gh workflow run ci.yml --ref fix/feat-339-live-e2e-diagnostics`)

- Scenario 1 — https://github.com/Blazheiko/vibe-template/actions/runs/47192799130 (head
  `12e07913`, temp commit with the failing spec). e2e-live steps: Build success, Live suite
  failure (1 failed, 47 passed), Live passkey suite success (3 passed), Build with API prefix
  success, Live prefix suite success (3 passed), 3× upload success. Artifacts:
  `playwright-live-report`, `playwright-live-passkey-report`, `playwright-live-prefix-report`
  (+ `coverage` from `quality`). Job e2e-live: failure; run: failure (quality, e2e success).
- Scenario 2 — https://github.com/Blazheiko/vibe-template/actions/runs/47195067547 (head
  `bebd8140`, temp commit with `exit 1` in the build step). Build failure, Live suite skipped,
  Live passkey suite skipped, Build with API prefix success, Live prefix suite success (3 passed),
  3× upload success (`No files were found` for `live/` and `live-passkey/`). Artifacts:
  `playwright-live-prefix-report` only (+ `coverage`). Job e2e-live: failure.
- Scenario 3 — https://github.com/Blazheiko/vibe-template/actions/runs/47230656581 (head
  `447cbba4`, clean). Artifacts: `playwright-live-report`, `playwright-live-passkey-report`,
  `playwright-live-prefix-report` (+ `coverage`). Job conclusion: see Evidence (to confirm;
  GitHub API was unreachable when this file was written).
- Run https://github.com/Blazheiko/vibe-template/actions/runs/47230580263 was cancelled: a
  dispatch that started on the temp commit after a failed push; not evidence.
- Temporary commits removed: branch history is `447cbba4` on top of `origin/dev` plus this file.

## Evidence of Completion

- make check: pending (coordinator)
- `pnpm --filter frontend typecheck`: clean; eslint + prettier on changed files: clean.
- `pnpm docs:build && pnpm docs:verify`: `verify-dist: all checks passed`.
- `node --test scripts/live-e2e.test.mjs`: 5 passed.
- CI scenarios 1–3: links above.
- Full green local `pnpm --filter frontend test:e2e:live`: pending — the attempt during this
  session ran under load average 40–130 (other agents): base suite 8 failed / 39 passed in 1.9 h,
  `live-passkey` and `live-prefix` `Timed out waiting 90000ms from config.webServer`. Environmental;
  rerun on an idle machine.
- Manual verification: the per-step summary of the runner and the three report folders checked
  in the local scenarios above.

## Notes for Next Session

- Confirm scenario 3 job conclusion (`gh run view 47230656581 --json jobs`).
- Rerun the full local `test:e2e:live` on an idle machine; the shared local `vibe_e2e_live` DB on
  5432 is migrated by another project — use a clean PG (e.g. `PGSQL_PORT=5433`) or recreate it.
- Follow-up candidates: flaky 503 on the first registration of `live-prefix`; `webServer` hides the
  stdout of `drizzle-kit migrate` (consider `stdout: 'pipe'` or a separate preparation step).
