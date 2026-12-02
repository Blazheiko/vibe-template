# feat-319 — Frontend: noUncheckedIndexedAccess in unit tests

Follow-up of feat-316 (`docs/plan/typescript-hardening-spec.md`, out of scope there).

## State

Done, ready for review.

## Changes

- `packages/frontend/tsconfig.vitest.json`: the `noUncheckedIndexedAccess: false` override is
  gone; the unit tests get the same indexed-access check as the app. It gave 108 diagnostics in
  21 files (20 specs and the `png.ts` helper).
- `src/__tests__/at.ts` (new): `at(items, index, what)` returns the item a test has just produced
  (mock calls, found elements, sent frames, gaps) or fails with `expected <what> #i, got n
  item(s)` instead of a TypeError on `undefined`. Used for list lookups in 14 specs.
- `src/__tests__/png.ts`: narrowed: every byte read goes through `at()`, a PNG without IHDR
  throws. Only a broken PNG behaves differently (fails earlier instead of NaN pixels).
- Test-only `!` (allowed by `packages/frontend/eslint.config.ts` for `src/**/__tests__/**`) on
  regex capture groups the pattern guarantees, palette tokens and the plugin hooks of the vite
  specs.
- `ws-payload-guards.spec.ts`: an empty payload's "wrong type" case adds the undeclared key
  `undeclared` (before: `undefined`); the case still compares the guard with ArkType.
- `NotificationsView.spec.ts`: a local `at` renamed `withId` (shadowed the helper).

No app code changed; no assertion removed or loosened; no new casts.

## Review

`/code-review` since main (standards + spec): no hard violations, spec matched. Applied:
`png.ts` uses the shared `at()` instead of its own byte helper; `useWebSocketConnection.spec.ts`
drops the guard `at()` duplicates and binds `sentRequests()` once. Not applied (judgement
calls): renaming `at`, a per-file wrapper for the repeated `'PATCH'` label.

## Evidence of Completion

- `vue-tsc --build` in `packages/frontend`: 0 errors (108 before the fixes).
- `make check` green (backend 4078, frontend 1862 — same count as main, landing 103,
  api-playground 115, shared 163, documentation 26).
- No UI, backend, DB, Redis or docs change: e2e / PG / Redis / docs suites not in scope.
- Golden path: the frontend unit suite runs as before (`pnpm --filter frontend test`).
