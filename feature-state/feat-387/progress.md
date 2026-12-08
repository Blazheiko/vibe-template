# feat-387 — Ф2 step 4: WS contracts in the feature model

## State

Implemented, PR open for review. Branch `refactor/feat-387-ws-contracts` from `origin/dev` (f09268c0).

## Baseline

`./init.sh` (make init) on a clean worktree of f09268c0: green. backend 283 files / 4228 tests,
frontend 142 / 2020, landing 6 / 103, api-playground 12 / 129, shared 168, docs 34, scripts 171.

## What changed

- `defineWsRoute({ contract, schemas: { body?, response }, handler, … })` in
  `app/routing/contract-route.ts`, checked by the same `EntryCheck` as `defineRoute`; routes it builds
  count as `hasLocalSchemas`.
- WS routes moved into their features: `features/admin/ws-routes.ts` + `admin-ws-controller.ts`,
  `features/support/ws-routes.ts` + `support-ws-controller.ts` (arrow handlers, no `.bind`).
  `app/routes/ws-routes.ts` only registers them. `app/controllers/ws/` is gone.
- Registry removed: `app/routes/contract-schemas/`, `contractSchemas`, `mergeContractSchemas`,
  `contractWsRouteDefiner`. `routing/contract-registry.ts` renamed to `routing/contract-types.ts`
  (types only).
- `route-contracts.spec.ts`, `define-route.spec.ts`, `layering.spec.ts` ported/extended; new
  `app/routes/ws-routes.spec.ts` (real WS table through the dispatcher).
- Docs (uk + en), ADR 0006 and 0005 addenda, plan status, backend README, backend-feature skill.

## Evidence of Completion

- `make check`: exit 0. backend 284 files / 4233 tests, frontend 142 / 2020, api-playground 12 / 129,
  landing 6 / 103, shared 168, docs 34, scripts 171; check:bundle-graph "850 modules, no schema and no
  validator library".
- `make test-pg` (throwaway pgvector pg16 on 5443): 73 files, 734 passed, 0 skipped.
- `make test-redis` (throwaway redis 7 on 6393): 22 files, 257 passed, 0 skipped.
- `pnpm docs:build && pnpm docs:verify`: passed.
- WS route table dump (`routesHandler(wsRoutes)`) on origin/dev vs branch: only the four handler
  names differ (`bound chat` → `chat`, …).
- Live golden path (app on throwaway PG/Redis, a user and an admin signed in over HTTP, Node
  WebSocket client): user `admin/subscribe_online_users` → 403 forbidden, `unsubscribe` → 200;
  admin `subscribe` → 200; `support_chat` with a numeric message → validation_failed;
  `support_open_chat` with an extra key → validation_failed, valid → 200 `ok` then
  `support_chat_error` push (no AI provider configured); unknown event → not_found; forged token →
  the upgrade is refused.

## Notes for Next Session

- No Close commit yet: the archive move comes after review.
