# feat-385 progress

Ф2 of `docs/plan/template-simplification-plan.md`, closed for HTTP: `ping` and `ready` move to
the new route syntax, the HTTP part of the global schema registry is removed (the WS registry
stays until Ф2 step 4), and the tutorial teaches the feature form. Branch
`refactor/feat-385-close-f2-http-registry` (solo mode).

## Current state

Implemented, checks green, PR #1188 open for review. Not merged; no Close commit yet.

## Done

- `app/features/health/`: `routes.ts` (ping, ready with schemas next to the route), `health-controller.ts`
  (+ new spec), `readiness-service.ts` (+ spec), `health-repository.ts` (out of the repositories
  barrel). `health-service.ts` removed (a pass-through once the demo handlers went).
- Demo handlers `setHeaderAndCookie`, `testMiddleware*` deleted with their response schemas and four
  other unreferenced demo schemas of `shared/responses/main-controller.ts`.
- Registry: `contract-schemas/main.ts`, the registry `defineRoute`, `contractRouteDefiner` removed;
  `toContractRoute` moved to `contract-route.ts`; WS registry kept.
- `route-contracts.spec`: every HTTP route has local schemas and no registry entry, the registry holds
  `ws ` keys only, a WS route needs its entry (negative controls for each); `define-route.spec`
  HTTP checks ported to `defineRoute({ contract, schemas, handler })`.
- `controllers/http/entity-id-inputs.spec.ts` → `routes/`; `controllers/http/`, `services/core/`,
  `repositories/health/` gone.
- Docs (both locales), backend README, ADR 0005 addendum 2026-12-08, plan status line.
- `notes` tutorial: 17 files (9 new, 7 edits, 1 generated migration); plan said 21, target ≤ 12.

## Evidence of Completion

- Baseline `make check` on origin/dev 2855540b (clean worktree, before edits): exit 0; backend 283
  files / 4224 tests, frontend 2020, api-playground 129, landing 103.
- `make check` on the branch: exit 0; backend 283 files / 4228 tests (−1 demo spec, −1 registry
  "no entry" test, +3 health-controller, +3 route-contracts), frontend 2020, api-playground 129,
  landing 103; lint 0 errors, the same 3 warnings as the baseline.
- `make test-pg` (pgvector pg16 on 5440): 73 files, 734 passed, 0 skipped.
- `make test-redis` (redis 7 on 6390): 22 files, 257 passed, 0 skipped.
- `pnpm docs:build && pnpm docs:verify`: passed; every GitHub link in documentation/, skills, ADRs
  and the README resolves to a file on the branch (script).
- Route table: `routesHandler(httpRoutes)` dumped on origin/dev and the branch: 99 routes, identical
  except the handler names of ping and ready (`bound ping` → `ping`, `bound ready` → `ready`).
- Tutorial code applied to a scratch worktree (notes + hello exactly as the docs show, migration
  generated): `pnpm typecheck`, eslint on the files, vitest (notes, hello, layering, routes: 212
  passed). Live on a fresh DB with the demo user: every hello and notes request of the tutorial
  answers as documented (200/400/422×3; login, create, list, 401, 422×2, 415, 403); ping 200,
  ready 200.
- Found and fixed while doing that: the tutorial specs used conditional `expect` (lint error), and
  `hello` without middlewares failed `web-and-api-routes.spec` — now a web group.

## Notes for Next Session

- The `backend-feature` skill (feat-386 owns it) should switch to the feature form; the PR lists
  what it should say.
- Close: move the row to the archive and delete this folder in the last commit.
