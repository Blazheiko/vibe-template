# feat-316 — Vue: strict indexed access and returns, service worker config

Spec: `docs/plan/typescript-hardening-spec.md` (stage 4).

## State

Done, ready for review.

## Changes

- `noUncheckedIndexedAccess`, `noImplicitReturns`, `noFallthroughCasesInSwitch`,
  `noUnusedLocals`, `noUnusedParameters` in api-playground (`tsconfig.app.json`,
  `tsconfig.node.json`) and frontend (`tsconfig.app.json`, `tsconfig.node.json`, the six
  `e2e*/tsconfig.json`, the new `tsconfig.sw.json`).
- api-playground (the report's 4, plus 2 casts the flag made unnecessary): the first HTTP group
  read through a local; the type-class fallback without a second lookup; the forced
  `eslint-disable no-unnecessary-condition` in `OnThisPage.vue` gone (`??=`); the casts in
  `useLoadTest.ts` and `vite.config.ts` (`loadEnv`) removed.
- frontend app (the report's 23):
    - `useAuditLogQuery.ts`: a missing query key is an explicit `undefined` of `firstOf`/`allOf`;
    - `useModalDialog.ts`: the empty-list check is now the `first`/`last` check, which the
      compiler can see (the old `length === 0` check was right, but not visible to it);
    - `stores/notifications.ts`: the gap loop walks with a local `gap`; the head's lowest id with
      the same reduce `mergeHead` uses (a merged head is never empty);
    - `push-device.ts`: regex groups and bytes without unchecked indexing;
    - `NotificationOpenView.vue`: a missing `:id` is `''` like an empty array;
    - `App.vue`: `initializeApp` returns nothing on every path (its result is never used);
    - `service-worker.ts`: the notification-click callback returns `undefined` explicitly.
- frontend build scripts: `vite.palette.ts` (regex groups, token lookup), `vite.product.ts`
  (a missing palette token is an explicit error).
- frontend e2e (18): tuple `Promise.all` in `auth-look`, typed computed style in
  `reading-pages`, test-only `!` after an `expect(...).toBeDefined()` / a non-empty check in
  e2e-live, the unused `page` parameter of `visual.spec.ts`.
- Service worker: `tsconfig.sw.json` (`lib: ES2022 + WebWorker`, no DOM; includes
  `service-worker.ts` and `env.d.ts` for the Vite env typing), referenced from `tsconfig.json`,
  so `vue-tsc --build` (the package `typecheck`) checks it; excluded from `tsconfig.app.json`;
  the `/// <reference lib="webworker" />` moved from the SW to the one spec that imports it.
  Mutation check: `window.location` added to the SW fails `vue-tsc --build` (TS2304).
- Unit tests: three compile-only `typeChecks` functions are referenced from a test
  (noUnusedLocals) instead of an `eslint-disable no-unused-vars`.

## Deviation from the spec

- Unit tests (`tsconfig.vitest.json`, which extends the app config) keep
  `noUncheckedIndexedAccess: false`: about 110 diagnostics in specs, not in the spec's scope
  (app + e2e configs). The other four flags apply to them. Follow-up candidate.

## Evidence of Completion

- `make check` green locally (backend 4001, frontend 1862, landing 103, api-playground 115).
- `pnpm --filter frontend test:e2e`: 267 passed, 5 failed. Four are the Firefox specs that cannot
  launch the browser on the dev machine (`browserType.launch: Failed to launch the browser
process`, as in the evidence of feat-311/312); the fifth,
  `e2e/mock/install-app-webkit.spec.ts`, timed out once under the full run and passed alone
  `--repeat-each 3` (18 passed). CI's `e2e` job is the authoritative run.
