# feat-476: Vite 8 for frontend, landing and backend tests

## State

Review on `chore/feat-476-vite-8`.

## Context

Dependabot PR #1317 (vite 7.3.8 → 8.4.4, lockfile only) failed CI: `quality` (lint: `esbuild`
deprecated in `packages/frontend/vite.config.ts:34`, `vite.sw.config.ts:19`), every job that
builds the frontend (lightningcss: "Invalid empty selector" on `+ .form-message`), plus warnings
about extensionless imports for `configLoader: 'native'`.

## Done so far

- `vite` `^7.3.8` → `^8.4.4` in frontend, landing and backend (lockfile: 8.4.4 everywhere;
  VitePress keeps its own vite 6).
- `vite.console.ts`: the console strip moves from the deprecated `esbuild.pure` to
  `build.rolldownOptions.treeshake.manualPureFunctions` (app and service worker).
- `rollupOptions` → `rolldownOptions` (deprecated alias) in `vite.sw.config.ts`, `vite.theme-boot.ts`.
- `account-sections.css`: `* + .form-message` → `.form-message:not(:first-child)`; scoped CSS
  dropped the `*` and lightningcss refused the empty selector. The unit spec pins the new rule
  and forbids a leading `*` combinator.
- Config imports carry `.ts` (frontend `vite.*.ts`, landing `vite.config.ts`, `build/*.ts`,
  `src/routes.ts`): no `configLoader: 'native'` warning; `allowImportingTsExtensions` in the
  node tsconfigs (and landing `e2e/tsconfig.json`).
- e2e: lightningcss writes `#ffffff` as `#fff` in custom properties; `longHex`/`hexRgb` in
  `e2e/mock/support.ts` read both (auth-look, auth-contrast, default-palette). No app code reads
  colour tokens at run time (only `scroll-restore.ts` reads computed scroll margins).
- Docs (uk/en `frontend/index.md`): the strip is Rolldown tree-shaking, not `esbuild.pure`.

## Baseline

`./init.sh` green on `origin/dev` @ `3e5e7152` (second run; the first hit `ENOTEMPTY` on
`node_modules/.vitest-cache` at frontend test start-up): landing 103, frontend 2172, backend
4632, shared 177, documentation 51, scripts 287.

## Evidence of Completion

- `make check` exit 0: shared 177, landing 103, frontend 2172, backend 4632, documentation 51,
  scripts 287 (0 failed); lint 0 errors, 5 warnings (as on dev); bundle graph 859 modules (dev
  880); cold start `/login` 143.1 KB (dev 144.7 KB), budget 147.5 KB.
- `pnpm --filter frontend test:e2e`: 279 passed (before the e2e helper fix: 3 failed on `#fff`).
- `make test-e2e-landing`: 36 passed.
- `test:e2e:stale-build` 1 passed, `test:e2e:sentry` 9 passed.
- `pnpm docs:build && pnpm docs:verify`: all checks passed.
- Production bundle: 0 `console.log/info/debug/trace` in the app and the service worker (the
  worker source has 9 `console.log`), `console.warn`/`error` kept.
- By hand: the Vite 8 dev server (port 5199) serves `/` with `/theme-boot.js` first (200), the
  scoped account stylesheet (200), and keeps `console.log` in dev transforms.
- Not run locally: `test:e2e:csp` and `test:e2e:security` (port 3000 hard-coded, held by the
  owner's running `make dev`); `test:e2e:live` (all three: the leftover throwaway database
  `vibe_e2e_live` fails `db:migrate` with `type "llm_prompt_type" already exists`, before any
  test; the prefix build itself succeeded); `browsers`. They run in the release CI dev → main.
- Not needed: test-pg, test-redis (no backend code; backend Vitest on Vite 8 is in `make check`).

## Notes for Next Session

-
