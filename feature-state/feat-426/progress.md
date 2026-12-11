# feat-426 progress

## State

Done; the workflows ran green on the branch.
Ф7 of [the template simplification plan](../../docs/plan/template-simplification-plan.md) (revised in #1250).

## Decisions

- Common settings and both servers (app, mock build) in `packages/frontend/playwright.shared.ts`;
  `playwright.config.ts` (`test:e2e`: `chromium`, `mock`), `playwright.browsers.config.ts`
  (`test:e2e:browsers`: `firefox`, `webkit`, `Mobile Safari`, `mock-firefox`, `mock-webkit`),
  `playwright.sentry.config.ts` (`test:e2e:sentry`, its own server; a file of the sentry module).
- `install-app-firefox` / `install-app-webkit` leave `mock` (`testIgnore`) and join `mock-firefox` /
  `mock-webkit`; `install-app-chromium` stays in `mock`.
- On CI the app server runs `pnpm run build && pnpm run preview`: a workflow builds only `shared`
  (the separate frontend build step of the `e2e` job is gone).
- Live suites: `scripts/live-e2e.mjs` takes suite ids and runs each after the build it needs
  (`test:e2e:live live-passkey`), so the nightly matrix runs one script per suite (`script` field).
  `ci.yml` `e2e-live` keeps `build` + `live`.
- Nightly matrix: `script`, `browsers` (what `playwright install` gets) and `browser-set` (cache
  key) per suite; the sentry entry and the `test:e2e:sentry` script are edits of the sentry
  manifest, the stale-build entry of the pwa manifest.
- `visual` removed (config, `e2e-visual/` tracked files, script, typecheck, ignores). Local
  untracked baselines in `packages/frontend/e2e-visual/__screenshots__/` left on disk.

## Evidence of Completion

- `./init.sh` on the branch start: exit 0.
- Before (`origin/dev` worktree, `playwright test`): 453 tests, 141 s, 82 failed — every Firefox
  test: Firefox 1555 does not start on this Mac ("Could not find profile folder"), also outside
  the sandbox.
- After: `test:e2e` 272 passed (chromium 3, mock 269), 61 s; `dist-e2e-sentry` not rebuilt.
- `test:e2e:sentry` 9 passed (44 s). `test:e2e:browsers` 172 tests: webkit, Mobile Safari,
  mock-webkit 90 passed; the 82 Firefox tests fail to launch locally (see before).
- `make check` exit 0 (373 s): backend 4352, frontend 2052 (2058 − 6 removed meta-tests), landing
  103, shared 171, scripts 245 (+5 `selectSteps`), documentation 34.
- `pnpm docs:build && pnpm docs:verify`: passed.
- Modules: `make verify-modules` clean; `node --test scripts/modules.test.mjs
scripts/template-add.test.mjs scripts/new-project.test.mjs` 42 passed.
- Profile base (`profiles.sh new base`): no Sentry config, script or suite, no stale-build;
  `verify-modules` clean; `template:add sentry pwa --from <template>` gives the template's text
  byte for byte in the 7 touched files.
- Profile base `test:e2e`: 250 tests, 40 failed in mock specs — the same 40 on a base generated
  from `origin/dev` @ `53c90dca`: pre-existing (the specs assume the full modules), recorded in the
  plan as a separate feature.
- Workflow runs on the branch (dispatched): CI https://github.com/Blazheiko/vibe-template/actions/runs/48834231989
  green — `e2e` 194 s (`test:e2e` 272 passed, landing 36), `e2e-live` 389 s (`live` 47 passed),
  `quality` green; E2E extra https://github.com/Blazheiko/vibe-template/actions/runs/48834238721
  green — `browsers` 172 passed (Firefox included), `sentry` 9, `live-passkey` 3, `live-prefix` 3,
  `security`, `csp`, `stale-build` green.
- Before, the last green CI on `main` (run 48765008670): `e2e` 420 s (453 tests, 5.5 min),
  `e2e-live` 505 s (47 + 3 + 3 tests). After: `e2e` −54 %, `e2e-live` −23 %.
