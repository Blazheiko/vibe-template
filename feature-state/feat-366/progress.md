# feat-366 progress

Ф3 of `docs/plan/template-simplification-plan.md`: `shared` without a manual rebuild for typecheck
and tests. Branch `chore/feat-366-shared-without-rebuild` (solo mode).

## Current state

Implemented, in review.

- Vitest of every package reads `shared/src` (`shared-source` condition): backend
  `ssr.resolve.conditions` = Vitest's default (Vite server conditions without `module`) with
  `shared-source` first; frontend `sharedSource()` plugin, landing and api-playground configs apply
  it in `serve` including mode `test`. `vite build` (bundle graph, cold start) and Docker still read
  `dist`.
- Typecheck: `tsc` with project references reads the referenced `dist` (verified: a source redirect
  or `customConditions` give TS6305 / stale types), so backend `typecheck` runs
  `tsc --build ../shared` first (0.46 s when up to date); frontend, landing and playground already
  run `vue-tsc --build`. Root `lint` runs `build:shared` first: typed rules read `dist` too (a stale
  `dist` gave false `no-unsafe-*` errors).
- `vite` added to backend devDependencies (^7.3.7, as in the other packages) for
  `defaultServerConditions`.
- Plan: Ф2 step 3 joins the Ф3 migration (owner's decision), order of Ф3 recorded.
- Docs: AGENTS.md, tutorial (uk/en), shared/index, project-structure, how-backend-works,
  reference/scripts and make (uk/en), backend-feature skill.

## Evidence of Completion

- Baseline: dev @ b519733a = tree of #1168 that passed `make check`.
- Acceptance: an export added to `shared/src` and absent from `dist`
  (`grep -c` in dist/limits/index.d.ts = 0), without `build:shared`: `pnpm --filter backend
typecheck` exit 0, backend and frontend Vitest specs using it pass, `pnpm --filter frontend
typecheck` exit 0. Reverted.
- Regression specs: `backend/src/shared-source.spec.ts` (`import.meta.resolve('shared/limits')` is
  `shared/src`), `frontend/src/__tests__/vite-shared-source.spec.ts` (plugin in serve dev/test,
  not in build). Mutation of each config turns its spec red.
- First full `make check` was red (306 backend tests): Vite's default server conditions include
  `module`, which Vitest leaves out; `@opentelemetry/api` resolved to an unloadable ESM build. Fixed
  by mirroring Vitest's default; narrow runs had not shown it.
- `make check`: exit 0. backend 4195, frontend 2020, landing 103, api-playground 129; bundle graph
  850 modules, no schema; cold start 136.3 of 136.7 KB.
- `make test-pg` (PG + Redis URLs): 72 files, 731 passed, 0 skipped. `make test-redis`: 22 files,
  257 passed.
- `pnpm docs:build && pnpm docs:verify`: all checks passed.
- Not run: frontend e2e (no app code change; build reads dist as before).
