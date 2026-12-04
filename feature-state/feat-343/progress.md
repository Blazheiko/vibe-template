# feat-343 — frontend unit tests in `node` (testing analysis 3.6)

Plan: `docs/plan/testing-improvements-tasks.md` → feat-343. Analysis: `docs/testing-analysis-2026-12-03.md` 3.6. Mechanism fixed by the plan: a `// @vitest-environment node` line at the top of each moved spec; `packages/frontend/vitest.config.ts` is unchanged (`environment: 'jsdom'` stays the default).

## State

T2–T5 done. 47 of 131 frontend spec files run in `node`. No measurable wall-clock gain (see T5); recorded as data, as the plan allows. Waiting for `make check` (coordinator), then review.

## Files modified

- `feature-state/feat-343/progress.md` — this file.
- 47 spec files under `packages/frontend/`, one added first line `// @vitest-environment node` each, nothing else changed:
    - `scripts/__tests__/cold-start-budget.spec.mjs`
    - `src/__tests__/`: `build-timestamp`, `design-tokens`, `legacy-styles`, `pwa-images`, `vite-backend`, `vite-palette`, `vite-product`, `vite-targets` (`.spec.ts`)
    - `src/composables/__tests__/`: `useAdminChannel`, `useAdminUserDetailModal`, `useBroadcastHandler`, `useDateFormat`, `useProfileSave`, `useReauth`, `useSessionLifecycle`
    - `src/locales/__tests__/`: `mode-palette-labels`, `notification-kinds`, `password-limits`
    - `src/plugins/__tests__/locales.spec.ts`
    - `src/stores/__tests__/support.spec.ts`
    - `src/utils/__tests__/`: `admin-query`, `api-client`, `api-core-support`, `api-feat-097`, `api-logout-all`, `api-logout`, `api-path`, `api-unauthorized-event`, `base-api-csrf`, `base-api-init-contract`, `base-api-session-renewal`, `base-api-staff-mfa`, `csrf-token`, `header-model`, `route-path`, `safe-redirect`, `staff-mfa`, `storage-url`, `support-send`, `validate-password`, `websocket-close`, `ws-client`, `ws-delivery-unknown`, `ws-payload-guards`
    - `src/views/admin/__tests__/`: `admin-pages`, `role-options`

## T2 · Baseline (before)

`pnpm --filter frontend test` (`vitest run --allowOnly=false`), one uncounted warm-up, then 5 sequential runs, nothing else running in the worktree. Vitest 5.0.5 prints the breakdown as shares of the summed phase time.

| Run | Duration | Breakdown                                                       |
| --- | -------- | --------------------------------------------------------------- |
| 1   | 13.63s   | environment 67%, tests 17%, import 12%, transform 4%, worker 1% |
| 2   | 13.12s   | environment 68%, tests 16%, import 12%, transform 4%, worker 1% |
| 3   | 12.65s   | environment 68%, tests 16%, import 12%, transform 4%, worker 1% |
| 4   | 13.07s   | environment 68%, tests 16%, import 11%, transform 4%, worker 1% |
| 5   | 13.27s   | environment 67%, tests 17%, import 12%, transform 4%, worker 1% |

Median **13.12s**. Every run: `Test Files 131 passed (131)`, `Tests 1871 passed (1871)`.

## T3 · The annotation switches the environment

`src/utils/__tests__/route-path.spec.ts` with the annotation and a temporary `it('…', () => { expect(typeof document).toBe('undefined') })`: `Tests 12 passed (12)`. The same temporary test without the annotation: `AssertionError: expected 'object' to be 'undefined'`, `Tests 1 failed | 11 passed (12)`. Temporary test removed.

## T4 · Candidates

1. `grep -L` over all 131 specs for `document`, `window`, `localStorage`, `sessionStorage`, `navigator`, `mount(`, `.vue` imports, `HTMLElement`, `location`, `Event(`, `DOMParser`, `matchMedia`, `IntersectionObserver`, `ResizeObserver`: 52 files (51 in `src/` plus `scripts/__tests__/cold-start-budget.spec.mjs`). The other 79 stay in jsdom.
2. Transitive import graph of each candidate (esbuild bundle with the `@` and `shared` aliases, metafile inputs) searched for the same browser globals. Real browser use in the graph: `router/index.ts`, `utils/base-api.ts` (`window.location.reload` in the default reload handler), `utils/app-type.ts`, `utils/preference-keys.ts` (`localStorage` in a try/catch), `stores/state.ts`, `stores/push.ts`, `utils/push-device.ts`, `utils/ws-api-response.ts`, `composables/useWebSocketConnection.ts`, `utils/sentry-service.ts`, `composables/useAccessSync.ts` (guarded by `typeof document`). The rest were false positives (comments, the word "history" as a variable or string).
3. Each candidate run alone in node (`pnpm --filter frontend exec vitest run <file>`); then each passing file run in jsdom and in node with `--reporter=verbose` and the output compared (timings stripped): **identical output for all 48 passing files** (same tests, no new warnings or errors in either environment).
4. Manual review of the specs whose graph reaches real browser code: the specs that use `base-api` either install `setReloadHandler(vi.fn())` before the reload path or never reach it; `useDateFormat` and `useProfileSave` import `stores/state` but never create the store (`window.innerWidth` would throw in node, and they pass); `useAdminChannel` tests the pure `createAdminChannel(deps)` (the real `useWebSocketConnection` module loads with `useWebSocket(…, { immediate: false })`, nothing connects); `ws-client`, `useSessionLifecycle` mock the socket composable.

Excluded (stay in jsdom):

| Spec                                               | Reason                                                                                                                                                                                                                                                                                   |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/components/menu/__tests__/menu-items.spec.ts` | Fails in node: imports `@/router` (`createWebHistory` and `document`/`window` in the scroll behaviour); `no tests` collected, load error.                                                                                                                                                |
| `src/utils/__tests__/public-address.spec.ts`       | Same: imports `@/router`, fails to load in node.                                                                                                                                                                                                                                         |
| `src/utils/__tests__/sentry-tracing.spec.ts`       | Fails in node (`Tests 2 failed (2)`): a Vue app with the browser Sentry SDK and router tracing.                                                                                                                                                                                          |
| `src/utils/__tests__/push-device.spec.ts`          | Fails in node (`2 failed \| 14 passed`): `push-device.ts` calls `window.atob` / `window.btoa`.                                                                                                                                                                                           |
| `src/composables/__tests__/useAccessSync.spec.ts`  | Passes in node, but only by the environment branch: `useAccessSync.ts` registers its `visibilitychange` listener under `typeof document !== 'undefined'`, so in node the module takes a different path than in the browser and that branch loses its coverage. Kept in jsdom on purpose. |

## T5 · After

Same procedure (warm-up, 5 sequential runs):

| Run | Duration | Breakdown                                                       |
| --- | -------- | --------------------------------------------------------------- |
| 1   | 13.94s   | environment 58%, tests 23%, import 14%, transform 5%, worker 1% |
| 2   | 13.46s   | environment 58%, tests 21%, import 14%, transform 6%, worker 1% |
| 3   | 12.53s   | environment 57%, tests 21%, import 15%, transform 6%, worker 1% |
| 4   | 16.03s   | environment 59%, tests 19%, import 16%, transform 5%, worker 1% |
| 5   | 14.48s   | environment 59%, tests 21%, import 15%, transform 5%, worker 1% |

Median **13.94s**. Every run: `Test Files 131 passed (131)`, `Tests 1871 passed (1871)` — the same counts as T2.

| Metric                            | Before (T2)  | After (T5)   |
| --------------------------------- | ------------ | ------------ |
| Median `Duration` (5 runs)        | 13.12s       | 13.94s       |
| Range                             | 12.65–13.63s | 12.53–16.03s |
| `environment` share of phase time | 67–68%       | 57–59%       |
| Test files                        | 131          | 131          |
| Tests                             | 1871         | 1871         |

Supplementary, to separate the effect from noise: 3 interleaved pairs (patch reverted / applied, `pnpm --filter frontend test` each): before 15.49s, 17.64s, 14.81s; after 12.52s, **604.55s**, 12.49s; then 3 more after-runs with full logs: 13.44s, 14.27s, 12.59s, no slow test in the logs. The 604.55s run (`tests 68%, import 28%, environment 3%`) did not reproduce in 9 other after-runs; at the same time the process table showed a vitest of another project on the machine and elapsed-time readings inconsistent with the reported durations, so it is treated as an external stall, not a hang in the moved specs. Pooled over all runs except that one, the median is 13.45s before (8 runs) and 13.45s after (10 runs).

**Conclusion:** the environment phase share drops by about 10 points, but the wall-clock `Duration` does not change beyond run-to-run noise (±1–2s on this machine): the remaining 84 jsdom files still bound the parallel run. The change is kept: it is annotation-only, every moved file was checked to run the same in node, and later specs can follow the same rule.

**`projects` proposal: not recommended now.** 47 annotations are manageable, and a second project would change `vitest.config.ts` (and the coverage setup of feat-342) for no measured gain. Revisit only if a later measurement shows jsdom setup as the bottleneck.

## Evidence of Completion

- T2/T5: medians 13.12s → 13.94s; `Test Files 131 passed (131)`, `Tests 1871 passed (1871)` in all 10 counted runs.
- T3: annotation verified (`typeof document` is `'undefined'` with it, `'object'` without).
- T4: each of the 47 moved files passes alone in node; jsdom and node verbose output identical per file.
- `pnpm --filter frontend typecheck`: exit 0.
- `eslint` and `prettier --check` on the 47 changed specs: exit 0, "All matched files use Prettier code style!".
- Manual verification of the golden path: not applicable (test-environment change only, no runtime code changed).
- `make check` (2026-12-04, coordinator): exit 0; backend 4140 passed, frontend 1871 (131 files), shared 168, landing 103, api-playground 122, documentation 26, scripts 138.
