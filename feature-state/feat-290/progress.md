# feat-290 · Frontend plan: review fixes

Two reviews of feat-278…feat-289 on `main` 25288d4f. Branch `fix/fe-review-fixes`, owner Blazheiko. Each finding was checked against the code before it was fixed. Each fix has a test that fails on the old code.

## Fixed

| Finding                                                                                                                                                              | Where                                   | Fix                                                                                       | Test                                             |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------ |
| A chunk of an abandoned navigation fails late and reloads the page the user left                                                                                     | `utils/preload-recovery.ts`             | `router.onError` recovers only the latest navigation                                      | `preload-recovery.spec`: abandoned navigation    |
| An earlier navigation's end cleared `pending` while the latest still loaded, so the window listener reloaded the wrong address and `preventDefault` broke the import | same                                    | `afterEach` / `onError` clear only their own navigation                                   | `preload-recovery.spec`: earlier navigation ends |
| The reload after the network came back skipped `decideRecovery` (no loop guard, no manual mode without storage)                                                      | same                                    | `online` calls `recover` again                                                            | 2 specs: manual without storage, attempt marked  |
| Cancel during a save drops the reload of the list and the screenshot warning                                                                                         | `KnowledgeBaseArticleForm.vue`          | Cancel disabled while saving                                                              | `AdminKnowledgeBaseView.spec`                    |
| Init polling starts after the page is gone                                                                                                                           | `useKnowledgeBaseInit.ts`               | `active` flag; no polling and no `onFinished` after unmount                               | `AdminKnowledgeBaseView.spec` (fake timers)      |
| Two "Load more" at once ask for the same cursor and append twice                                                                                                     | `useAuditLogQuery.ts`                   | `load(false)` returns while a load runs                                                   | `AdminAuditLogView.spec`                         |
| `aria-describedby` points at an error that is not in the DOM; `errorId` not reactive                                                                                 | `ui/UiField.vue`                        | `describedBy` only while the error is shown, computed                                     | `UiField.spec` (2)                               |
| One `<label>` around the time-zone search and select names only the search                                                                                           | `UiField.vue`, `AccountProfileForm.vue` | `controlId`: a div with `<label for>` for the select; the search has its own `aria-label` | `UiField.spec`                                   |

Also:

- The profile and password buttons use `UiButton` `loading` (`aria-busy`).
- The ui/ ESLint boundary also covers relative imports (`**/stores/*`, `**/utils/api*`).
- The README note on `AuthModalShell` points at the feat-285 evidence; it pointed at the removed `feature-state`.
- `docs/plan/frontend-tasks.md` matches the code. Four ticks claimed work that was not done: the separate Replay import, `Teleport` in `UiModal`, `UiInput`, `UiBadge`.

## Accepted limit

The window listener cannot tell which import failed. A late failure of an abandoned navigation's chunk, with no other navigation in flight, reloads the **current** address, never the page the user left. Tracking every unfinished navigation is not reliable: Vue Router 5 calls no `afterEach` for a navigation a guard redirected, so a leaked entry would disable the listener for good. The limit is commented in the code.

## Not in this feature (follow-ups)

- The Replay code in its own chunk when Sentry is on: needs a measurement with Sentry enabled.
- A single-flight `sentry.init` (called once, from `main.ts`).
- `UiConfirmDialog` on `UiButton` with a `danger` variant, plus `:focus-visible` / `:disabled` styles.
- `matchMedia` / `resize` listeners of `App.vue` and `stores/state.ts`: they live as long as the app.
- The commented-out blocks in `App.vue`.
- The `waitForTimeout` of `passkeys.spec`.
- feat-281: `<pwa-install>` in a `Teleport` once the WebKit hang is solved.

## Evidence of Completion

- Unit tests: 147 passed in the touched suites (ui, admin, account, preload-recovery). The 10 new tests: 4 recovery specs failed on the old code before the fix, and the 6 others fail when only the fixed source files are switched back to `main` (checked).
- Mock e2e: `account-profile`, `admin-audit-log`, `admin-knowledge-base`: 10 passed.
- `test:visual`: 28/28 equal to baselines taken on `main` 25288d4f.
- `test:e2e:stale-build` (a real A → B deploy under an open tab): 1 passed.
- `make check`: exit 0 (frontend 1106 tests, backend 3989; `/login` max 179.1 KB, budget 182.1 KB).
- `pnpm --filter frontend test:e2e`: 156 passed.
