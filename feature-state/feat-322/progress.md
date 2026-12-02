# feat-322 — progress

Spec: `docs/plan/typescript-hardening-2-spec.md` (feat-322). Branch `chore/feat-322-build-config-hygiene`
from `origin/dev` @ 72925731 (registry with feat-322 `in_progress`, #1022).

## State

Complete and verified; ready for `review`.

## What changed

- **Backend build without tests:** new `packages/backend/tsconfig.build.json` (extends
  `tsconfig.json`, excludes `src/**/*.spec.ts`, `src/**/*.test.ts`, `src/test-support/**`;
  `composite`/`declaration`/`declarationMap` off: nothing consumes the backend `.d.ts`, only the
  root editor `tsconfig.json` references the package, and it keeps using `tsconfig.json`).
  `build` = `tsc --build tsconfig.build.json`. The Dockerfile and `scripts/prod-local.sh` call
  `pnpm --filter backend build`, so they use it without a change. `start` / the image CMD stay
  `node dist/index.js`.
- **Tool configs typed:** `packages/backend/tsconfig.tools.json` (drizzle.config.ts,
  vitest*.config.ts, `allowImportingTsExtensions`, `noEmit`); backend `typecheck` runs it after
  `tsc --noEmit`. Finding: `strict: true` in `drizzle.config.ts` is not an option of
  drizzle-kit 1.0 (TS2353): removed, and the mention in `documentation/(en/)backend/database.md`
  updated.
- **Root `eslint.config.ts`:** the four backend tool configs leave the global ignore and are
  linted with `parserOptions.project: packages/backend/tsconfig.tools.json`; removed the dead
  blocks (`eslint.config.ts` + vitest allowDefaultProject, `controllers/types/index.d.ts`,
  drizzle allowDefaultProject). `no-restricted-imports` pattern `TEST_SUPPORT_IMPORT_PATTERN`
  (regex `(^|/)test-support(/|$)`) added to the three backend non-test blocks.
- **Vue packages** (frontend, landing, api-playground `eslint.config.ts`):
  `switch-exhaustiveness-check`, `consistent-type-imports`, `consistent-type-exports` with the
  root's options, in a block after the type-checked presets.
- **frontend globs:** `src/**/__tests__/*` → `src/**/__tests__/**` in `eslint.config.ts`
  (vitest plugin block) and `src/**/__tests__/**/*` in `tsconfig.vitest.json` (include) and
  `tsconfig.app.json` (exclude): in a tsconfig a trailing `**` matches no file, so the first try
  dropped every test from both projects (134 parse errors in lint).
- **Findings of the new rules, fixed (coordinator):** api-playground — 5
  `switch-exhaustiveness-check` (switches over a union ending in `default:` now name the last
  case: `null`, `'disconnected'`); frontend — 7 `consistent-type-imports` (`typeof import('…')`
  annotations → `import type * as …` / a named type import; `env.d.ts` is already a module, so a
  top-level `import type` is safe); backend `drizzle.config.ts`, now linted —
  `strict-boolean-expressions` on `dbConfig.password ?` → `!== ''`. Landing: none.
- **landing e2e:** `e2e/tsconfig.json` gets the five strict flags (`tsc --noEmit -p
e2e/tsconfig.json` passes).

## Evidence so far

- `rm -rf packages/backend/dist && pnpm --filter backend build`: `dist` holds 396 `.js`, 0
  `*.spec.js` / `*.test.js` / `test-support`, 0 `.d.ts`.
- `node dist/index.js` (local .env) starts: routes handler, static files cached, port 3000.
- `pnpm --filter backend typecheck` (incl. tools tsconfig) passes.
- Prettier on the changed files passes.

## Evidence of Completion

- **`make check`** (coordinator, 2026-12-02, after merging dev @ `be3af232` with feat-329, 324,
  326, 328, 325): exit 0. `verify-makefile: 55 targets OK`; lint 0 errors (3 pre-existing
  frontend e2e warnings); `check-bundle-graph: 845 modules`; `/login max 131.2 KB (uk), budget
133.8 KB`; backend `Test Files 275 passed (275)`, `Tests 4129 passed (4129)`; frontend `131
passed (131)`, `1870 passed (1870)`; landing `6 / 103`; api-playground `11 / 120`; shared
  `167 / 0 fail`; documentation `26`; scripts `83`.
- **`pnpm docs:build && pnpm docs:verify`:** `verify-dist: all checks passed`.
- **Image:** `docker build .` exit 0; in the image `packages/backend/dist` holds 396 `.js`, 0
  `*.spec.js` / `*.test.js`, 0 `test-support`, 0 `.d.ts`. `docker run` with the local `.env`
  (PG/Redis via `host.docker.internal`, `HOST=0.0.0.0`): `Listening http://0.0.0.0:3000`,
  container `Up (healthy)` (the image's HEALTHCHECK: `/api/ready` → `"status":"ok"`), scheduler
  jobs `outcome: "ok"`.
- **Golden path:** `pnpm --filter backend build` + `node dist/index.js` starts as before (see
  above); no runtime code changed besides the `drizzle.config.ts` condition (same behaviour).
- PG / Redis suites: not in scope (no DB or Redis code changed).

## Notes for Next Session

- None: the next step is review and merge.
