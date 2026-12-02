# feat-324 — progress

Spec: `docs/plan/typescript-hardening-2-spec.md` (feat-324). Branch
`chore/feat-324-route-registry-types` from `origin/dev` @ registry with feat-324 `in_progress`
(#1022).

## State

Implementation complete, ready for review. Type-level only: no runtime behaviour changed (the
`No middleware <name>` check at run time stays).

## What changed

- **Handler** (`app/routing/contract-registry.ts`): `ContractRouteInput` / `WsContractRouteInput`
  take `ContractHandler<TContext, TOut> = (context: TContext) => TOut | Promise<TOut>` (under the
  existing `NoInfer`), checked contravariantly. `TypedHandler` / `BivariantHandler` stay for the
  erased `RouteItem` and the raw definers (`defineRawRoute`, `defineRawWsRoute`, tests only).
  No controller of the route table needed a change: every one already matched its contract.
- **Middleware names** (`app/middlewares/kernel.ts`): `HttpMiddlewareName` (`session_web`,
  `csrf_guard`, `auth_guard`, `can:<Permission>`) and `WsMiddlewareName` (`ws_can:<Permission>`),
  as template literal types over `Permission`; the maps are
  `Readonly<Record<HttpMiddlewareName, Middleware>>` and
  `Readonly<Record<WsMiddlewareName, Middleware<WsContext>>>` (`byPermission` typed by its prefix).
- **Vendor stays app-independent** (`vendor/types/types.d.ts`): `RouteConfig`, `groupRouteItem` and
  `routeList` take `TMiddleware extends string = string`; `middlewares` is
  `readonly TMiddleware[]`. `router.ts` and `execute-httpMiddlewares.ts` accept `readonly string[]`.
- **Narrowing in app/routing**: route settings use `RouteConfig<…, HttpMiddlewareName>` /
  `WsMiddlewareName`; `HttpRouteList` / `WsRouteList` (`routeList<…>`) type the tables:
  `http-routes.ts` `satisfies HttpRouteList`, `ws-routes.ts` `satisfies WsRouteList` (the WS table
  was not annotated before), so group middlewares are checked too.
- **`queryArrays`**: `readonly (keyof QueryOf<C> & string)[]` (`[]` only for a contract without a
  query); `AUDIT_EVENTS_QUERY_ARRAYS` compiles unchanged.
- **Tests** (`define-route.spec.ts`): 20 new `@ts-expect-error` checks — HTTP: handler requiring a
  body field the schema lacks, typed payload on a bodyless route, unknown name, WS name on HTTP,
  unknown permission, unknown `queryArrays` key, `queryArrays` on a query-less contract, WS name /
  unknown name on an HTTP group, HTTP name on a WS group. WS: handler requiring a payload field,
  typed payload on a payload-less event, HTTP name on a WS route, unknown `ws_can:` permission.
  The WS runtime test uses `ws_can:users.read` instead of `'a'`.
- **Docs**: `routing.md` (uk, en): `queryArrays` / `middlewares` types, contravariant handler note,
  the quoted tsc error; `middlewares.md` (uk, en): typed names; `adding-a-feature.md` (uk, en),
  `guide/first-endpoint.md` (uk, en) and the `backend-feature` skill: `satisfies HttpRouteList` and
  a note on typed names / `queryArrays`.

## Evidence of Completion

- **Red first:** with only the new tests in place, `tsc --noEmit` (backend) reported
  `TS2578: Unused '@ts-expect-error' directive` for every new HTTP and WS check (16 lines; the 3
  group checks failed on the then-missing `HttpRouteList` / `WsRouteList` exports). So none of the
  cases was rejected before — all needed the change.
- **Manual proof (mutation):** every `@ts-expect-error` of `define-route.spec.ts` was removed at
  once and `tsc` rerun: all 39 directive targets (the 20 new and the 19 existing) report their
  error at the expected line; the file was restored afterwards. Group checks report on the group
  object (it fits neither a route nor a group of the list), so their directive sits above it.
- **Baseline:** the first `make check` (before any edit) passed build, format, typecheck and was
  killed during lint by the host for low memory (5 parallel worktrees); not a failure.
- **`make check`** after the last edit, run as its steps in sequence (same commands as
  `make -n check`) to stay within memory: `build:shared`, `verify-makefile`, `verify-compose`,
  `format:check`, `typecheck` → exit 0; `lint` (0 errors, 3 pre-existing frontend e2e warnings),
  `check:bundle-graph`, `check:cold-start` (`/login max 131.2 KB (uk), budget 133.8 KB`) → exit 0;
  `pnpm test` → exit 0: backend `Test Files 275 passed (275)`, `Tests 4118 passed (4118)`;
  frontend 1862 passed (131 files); landing 103; api-playground 115; shared 164 pass / 0 fail /
  0 skipped; documentation 26 / 0 / 0; scripts 47 / 0 / 0.
- **Docs:** `pnpm docs:build && pnpm docs:verify` → `verify-dist: all checks passed`.
- **PG / Redis / e2e:** not run here (shared local DB, run serially by the coordinator). The change
  is compile-time only; route tables load in `route-*.spec.ts` (in the run above).
- **Golden path:** the application's route tables (`http-routes.ts`, `ws-routes.ts`) compile under
  the narrowed types without edits beyond the `satisfies` annotation, and the route specs that load
  them pass, so the server starts with the same routes and middlewares.

- **`make check` as one command** (coordinator, 2026-12-02, after merging `origin/dev` with
  feat-329 @ `67d82f91`): exit 0. `verify-makefile: 55 targets OK`; lint 0 errors (3
  pre-existing frontend warnings); `check-bundle-graph: 844 modules`; backend `Test Files 275
passed (275)`, `Tests 4120 passed (4120)` (incl. the feat-329 layering/cycle spec with the new
  `import type` edge routing → middlewares); frontend `131 / 1862 passed`; landing `6 / 103`;
  api-playground `11 / 115`; shared `164 / 0 fail`; documentation `26`; scripts `47`.
- **PG / Redis suites:** not run: the change is types only (no SQL, no Redis code, runtime
  unchanged); `typecheck` and the unit suite are the proof per the spec.

## Notes for Next Session

- `defineRawRoute` / `defineRawWsRoute` keep the bivariant `TypedHandler` and untyped middleware
  names on purpose (machinery tests build their own routes with names like `'a'`).
