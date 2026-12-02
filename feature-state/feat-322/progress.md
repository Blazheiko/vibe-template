# feat-322 — progress

Spec: `docs/plan/typescript-hardening-2-spec.md` (feat-322). Branch `chore/feat-322-build-config-hygiene`
from `origin/dev` @ 72925731 (registry with feat-322 `in_progress`, #1022).

## State

Implementation written; **not yet verified by a full `make check`**. The `pnpm lint` run was
killed by Claude Code under system memory pressure (six worktrees checking in parallel), so the
lint findings the new rules expose in frontend / landing / api-playground are not known yet and
not fixed. Not ready for `review`.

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
  (vitest plugin block), `tsconfig.vitest.json` (include) and `tsconfig.app.json` (exclude).
- **landing e2e:** `e2e/tsconfig.json` gets the five strict flags (`tsc --noEmit -p
  e2e/tsconfig.json` passes).

## Evidence so far

- `rm -rf packages/backend/dist && pnpm --filter backend build`: `dist` holds 396 `.js`, 0
  `*.spec.js` / `*.test.js` / `test-support`, 0 `.d.ts`.
- `node dist/index.js` (local .env) starts: routes handler, static files cached, port 3000.
- `pnpm --filter backend typecheck` (incl. tools tsconfig) passes.
- Prettier on the changed files passes.

## Evidence of Completion

Pending: full `make check` (with lint), `pnpm docs:build && pnpm docs:verify`, image build.

## Notes for Next Session

1. `pnpm lint` and fix what the new Vue-package rules report (`eslint . --fix` for type
   imports; switch exhaustiveness by hand) and anything in the backend tool configs.
2. `make check`, `pnpm docs:build && pnpm docs:verify`; `docker build --target production .`
   (or `make prod-local`) to confirm the image starts.
3. Fill Evidence of Completion, then set `review`.
