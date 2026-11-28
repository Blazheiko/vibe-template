# feat-280 · Lazy Sentry SDK

Tasks T13–T17 of [docs/plan/frontend-tasks.md](../../docs/plan/frontend-tasks.md). Branch `feat/fe-sentry-lazy`, owner Blazheiko.

## State

All tasks T13–T17 done; ready for review.

## Baseline (T13)

`make check` on `05763825` (main with feat-278): exit 0. Guarantees kept as the regression set: `e2e/sentry/replay-url-token.spec.ts` (7 tests: the token never reaches a replay), the sanitizing of `beforeSend`/`beforeBreadcrumb`/`beforeSendSpan` (`sentry-service.spec.ts`, `sentry-tracing.spec.ts`).

## Changes

- **T14.** `sentry-service.ts`: no static `@sentry/vue`; `init(app, router): Promise<void>` imports it dynamically when Sentry is on, and returns at once when it is off. Calls of `captureException`/`captureMessage`/`setUser` while the SDK loads, and window `error`/`unhandledrejection` in that time, wait in a buffer of `PENDING_LIMIT` (50, oldest dropped) and are replayed after `Sentry.init`; a failed import turns Sentry off and drops them. `main.ts` awaits `sentry.init` **before `app.use(router)`** and before `app.mount`.
    - Found while testing (T16): with `await import()` after `app.use(router)`, as the plan put it, the first navigation starts before the router instrumentation hooks in, and the pageload goes out as the browser's own span named by the URL (`auto.pageload.browser`, source `url`). Before `app.use(router)` it is `auto.pageload.vue` named `About`. The preload recovery and `router.onError` of feat-278 moved there too, so they also cover the first navigation.
    - Not done as the plan put it: a separate `import()` for `replayIntegration`. It is exported by the same `@sentry/vue` module, so a second import of it would not split the code; a split needs a direct import of `@sentry-internal/replay`, which is not a dependency of the frontend. The whole SDK, replay included, is one lazy chunk.
    - No temporary `app.config.errorHandler` (the plan's alternative): the mount awaits the SDK.
- **T15.** `@sentry/*` and `@sentry-internal/*` are forbidden in the cold start (`FORBIDDEN_IN_COLD_START`, with a unit test). The ESLint rule on `@sentry/*` imports and `check-bundle-graph` needed no change.
- **T16.** `sentry-lazy.spec.ts` (5): no import when off, replay in order, buffer bound, window errors while loading, failed import. `sentry-service.spec.ts`/`sentry-tracing.spec.ts` await `init`. e2e: `e2e/sentry/early-errors.spec.ts` (an error thrown in the root component during the first mount reaches the SDK; the hook `utils/e2e-mount-error.ts` is compiled in only with `VITE_E2E_SENTRY_MOUNT_ERROR`, set by the `sentry` Playwright build, and acts only with `?e2e-mount-error`), `e2e/sentry/first-navigation-trace.spec.ts` (the pageload span is `auto.pageload.vue` named by the route; it failed with the earlier order — a real negative control), `e2e/mock/sentry-off.spec.ts` (no `__SENTRY__` global with Sentry off). The envelope reader moved to `e2e/sentry/envelopes.ts`.
- **T17.** Budget 189 000 B; docs: `documentation/backend/observability.md` (+ en, "Lazy SDK"), the bootstrap row and diagram of `documentation/frontend/index.md` (+ en).

## Measurements

Cold start (`check-cold-start-budget.mjs`, gzip, Sentry off):

|                   |      en |      uk |      pl |                max |
| ----------------- | ------: | ------: | ------: | -----------------: |
| before (feat-278) | 277 636 | 286 846 | 285 872 |            286 846 |
| after             | 175 782 | 184 992 | 184 018 | 184 992 (180.7 KB) |

−101 854 B (−35.5 %). With Sentry on (the `sentry` e2e build: replay on, `vite preview`, en): `/login` loads 165 078 + 151 490 (the SDK chunk) + 11 560 = 328 128 B gzip; the first render (`Sign In` visible) in 284 ms locally. Not limited by `make check` (by decision T14).

## Evidence of Completion

- `make check`: exit 0, also after merging `main` with feat-279 and feat-288 (`check-cold-start-budget: /login max 181.5 KB (uk), budget 184.6 KB.`; frontend 1056 tests, backend 3989).
- `pnpm --filter frontend test:e2e`: 141 passed after merging `main` (138 + `sentry-off` + 2 new in `e2e/sentry`); the `sentry` project alone: 9 passed.
- `e2e-security` `stale-chunk` + `service-worker`: 5 passed; `test:e2e:stale-build`: passed (the bootstrap order changed).
- `pnpm docs:build && pnpm docs:verify`: `verify-dist: all checks passed`.

## Notes for Next Session

- `feat-281` is blocked (WebKit hang without the static pwa-install import); next feature for this owner after this one: `feat-284`.
