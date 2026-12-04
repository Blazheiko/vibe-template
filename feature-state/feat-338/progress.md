# feat-338 — false-positive `api-doc` test (testing analysis 3.1)

Plan: `docs/plan/testing-improvements-tasks.md` → feat-338. Analysis: `docs/testing-analysis-2026-12-03.md` 3.1.

## State

T2–T5 done, the test is fixed. Waiting for `make check` (coordinator), then review.

## Cause

The `useApiSettingsStore` mock in `api-doc.spec.ts` had no `setPathPrefix`. `fetchRoutes()` builds the flat routes first and calls `apiSettingsStore.setPathPrefix(...)` afterwards, so the call threw a `TypeError`, the `catch` put its message into `store.error`, and the URL assertions on the already built routes stayed green.

## Files modified

- `packages/api-playground/src/stores/__tests__/api-doc.spec.ts` — the mock returns one shared `setPathPrefix = vi.fn()` spy (cleared in `beforeEach`); the test asserts `store.error` is `null`, and `setPathPrefix` was called once with `'api'` (the normalized `pathPrefix` of the fixture).
- `feature-state/feat-338/progress.md` — this file.

## T2 · Reproduction (before the fix)

`vitest run src/stores/__tests__/api-doc.spec.ts --silent=false` in `packages/api-playground`: `Tests 1 passed (1)`, with in `stderr`:

```
stderr | src/stores/__tests__/api-doc.spec.ts > the full URL of a route in the playground > is the prefix and the contract path for a route with a contract
Error fetching route data: TypeError: apiSettingsStore.setPathPrefix is not a function
    at Proxy.fetchRoutes (packages/api-playground/src/stores/api-doc.ts:326:30)
```

Note: a plain `pnpm --filter api-playground test` (Vitest 5.0.5) in this environment does not print the console output of passing tests at all; the `stderr` above shows only with `--silent=false`. So the noise is invisible in a default run, not just ignored.

## T4 · Control

- `setPathPrefix` removed from the mock (fixed assertions kept): **fails**, `1 failed (1)`:
  `AssertionError: expected 'apiSettingsStore.setPathPrefix is not…' to be null` at `expect(store.error).toBeNull()` (`api-doc.spec.ts:73`).
- Mock restored: **passes**, `1 passed (1)`, no `stderr` with `--silent=false`.

## T5 · Noise in `stderr` of green tests (not fixed in feat-338; input for feat-341 T6)

Runs: `vitest run --silent=false` in `packages/api-playground` (11 files, 122 tests passed) and `packages/frontend` (131 files, 1871 tests passed). No `TypeError` / `Error` / `console.error` in either run (after the fix). `api-playground`: no `stderr` output at all. `frontend`: 61 `stderr` blocks, all one Vue warning in one file:

| File                                                                         | Test                                                                                                 | Message                                                |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `packages/frontend/src/views/admin/__tests__/AdminKnowledgeBaseView.spec.ts` | `AdminKnowledgeBaseView > says that "Delete" failed` (×8)                                            | `[Vue warn]: Failed to resolve component: router-link` |
| same                                                                         | `> clears the message of a failed action when the next one succeeds` (×7)                            | same                                                   |
| same                                                                         | `> says that the screenshot of a saved article was not uploaded` (×6)                                | same                                                   |
| same                                                                         | `> reports a failed reindex of everything and the articles it could not embed` (×6)                  | same                                                   |
| same                                                                         | `> offers no Cancel while the article is saved` (×6)                                                 | same                                                   |
| same                                                                         | `> says that "Reindex" failed` (×5)                                                                  | same                                                   |
| same                                                                         | `> says that "Del Screenshot" failed` (×5)                                                           | same                                                   |
| same                                                                         | `> starts no init polling once the page is gone` (×3)                                                | same                                                   |
| same                                                                         | `> shows the error of a failed list and does not offer to initialise` (×3)                           | same                                                   |
| same                                                                         | `> offers to initialise an empty knowledge base` (×3)                                                | same                                                   |
| same                                                                         | `> ignores the answer of an init started before the page went` (×3)                                  | same                                                   |
| same                                                                         | `> by role (feat-240) > a support_operator only reads: no edit, delete, reindex or bulk action` (×3) | same                                                   |
| same                                                                         | `> by role (feat-240) > a kb_editor edits articles but runs no bulk provider call` (×3)              | same                                                   |

The tests mount the view without a router (or a `router-link` stub). `frontend` has no shared `setupFiles`, so nothing silences `console.*` globally; the list is the whole output.

## Evidence of Completion

- `pnpm --filter api-playground test`: `Test Files 11 passed (11)`, `Tests 122 passed (122)`; with `--silent=false` no `stderr`.
- `pnpm --filter frontend test`: `Test Files 131 passed (131)`, `Tests 1871 passed (1871)` (unchanged package; run for T5).
- `pnpm --filter api-playground typecheck`: exit 0.
- `eslint` and `prettier --check` on `api-doc.spec.ts`: exit 0, clean.
- Readiness criterion (removing `setPathPrefix` from the mock fails the test): met, see T4.
- `make check` (2026-12-04, coordinator): exit 0; backend 4130 passed, frontend 1871, shared 168, landing 103, api-playground 122, documentation 26, scripts 133. (Two earlier runs under load average 30–40 / machine sleep timed out in auth-service.contract.spec.ts and oauth-service.spec.ts; both files pass alone, 229/229, and on the idle rerun.)
- Manual verification: not applicable (test-only change).

## Notes for Next Session

After `make check`: set `review`, PR into `dev`. On "Mark feat-338 done", move the T5 list into `evidence`; feat-341 references it in its `description` when it starts.
