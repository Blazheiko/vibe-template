# feat-347 · console.error guard in the frontend unit tests

## State

Implemented and verified locally; `make check` is left to the coordinator. Branch
`chore/feat-347-frontend-console-guard`.

## Decisions

- **Copy with a pointer and a parity test, not a shared module.** The frontend cannot import
  `packages/api-playground/src/__tests__/*`: every frontend tsconfig is a composite project whose
  `include` is its own `src/` (a file outside it fails `vue-tsc --build` with "not listed within the
  file list of project"), and a relative import across packages couples the two packages for three
  test files. `shared` is a runtime package of schemas and utilities, and a new workspace package
  is more than three test files need. So each package keeps `src/__tests__/console-error-guard.ts`,
  `console-error-guard-state.ts` and `console-error-guard-state.spec.ts`, each with a pointer
  comment, and `packages/frontend/src/__tests__/console-error-guard-copies.spec.ts` (node
  environment) asserts that the three files are byte-identical in both packages. Control: one extra
  line in the frontend copy of the state module fails that test (1 failed, 2 passed, exit 1).
- **jsdom errors.** jsdom writes its own errors (`Not implemented: navigation to another Document`)
  to the console of Node (`node:console`), not to the console Vitest gives the test; probed:
  `nodeConsole === console` is false in a jsdom spec, and a replaced `nodeConsole.error` received the
  message. `environmentOptions.jsdom.console: true` does not help (it forwards to the same Node
  console). The guard now replaces `error` on both consoles (one when they are the same object) and
  restores both in its `afterAll`. A spy on `console` does not catch these; only
  `allowConsoleError()` expects them. The change is in both copies (the api-playground suite stays
  green: 12 files, 129 passed).
- `setupFiles: ['./src/__tests__/console-error-guard.ts']` in `packages/frontend/vitest.config.ts`;
  the same setup file serves jsdom and `// @vitest-environment node` specs.

## Cases found by the full frontend run

| File                                                       | Test                                                                              | Message                                                                                                                   | Fix                                                                                                                                                                                                                                                             |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/views/__tests__/DashboardView.spec.ts`                | any (flaky; seen once as `stderr \| unknown test` in a full `--silent=false` run) | `Network error: [TypeError: Failed to parse URL from /api/notifications/unread-count]` (`console.error` in `base-api.ts`) | Fixed at the cause: with a signed-in user the real notifications store calls `refreshSoon` and reads the count 300 ms later through the real API. The spec mocks `notificationsApi.unreadCount` of `@/utils/api` with a read that never answers. Control below. |
| `src/utils/__tests__/sw-manager.spec.ts`                   | `startServiceWorker > does not listen at all outside production`                  | `Not implemented: navigation to another Document` (jsdom, via `node:console`; printed with no test attribution before)    | Fixed at the cause: the dev clean-up saw a controlling worker (`controller: {}`) and called `location.reload()` after the test. `stubWorkerHost({ controller: null })` for this test; the test checks only that no listener is added.                           |
| `src/views/admin/__tests__/AdminKnowledgeBaseView.spec.ts` | 13 tests (feat-338 list)                                                          | 61 × `[Vue warn]: Failed to resolve component: router-link` (`console.warn`, not caught by the guard)                     | `stubs: { RouterLink: RouterLinkStub }` in `mountView`. `vitest run <file> --silent=false`: 0 `router-link` / `Vue warn` lines (61 before), 13 passed.                                                                                                          |

No test needed `allowConsoleError()`; the specs that expect `console.error` already mock it with
their own `vi.spyOn(console, 'error').mockImplementation(...)`.

DashboardView control: a temporary 500 ms wait in the first test, without the mock: 1 failed
("Unexpected console.error in the test (1) … Network error … unread-count"); with the mock: 12
passed. The wait was removed.

## Files modified

- `packages/frontend/vitest.config.ts` (`setupFiles`)
- `packages/frontend/src/__tests__/console-error-guard.ts`, `console-error-guard-state.ts`,
  `console-error-guard-state.spec.ts`, `console-error-guard-copies.spec.ts` (new)
- `packages/api-playground/src/__tests__/console-error-guard.ts` (`node:console`, pointer),
  `console-error-guard-state.ts` (pointer)
- `packages/frontend/src/views/__tests__/DashboardView.spec.ts`,
  `src/utils/__tests__/sw-manager.spec.ts`, `src/views/admin/__tests__/AdminKnowledgeBaseView.spec.ts`
- `documentation/backend/testing.md`, `documentation/en/backend/testing.md` (section renamed to
  cover the frontend), `documentation/playground/index.md`, `documentation/en/playground/index.md`
  (anchor)

## Controls (temporary specs under `packages/frontend/src/__tests__/tmpctl/`, removed)

`npx vitest run <file> --allowOnly=false`, one file per run:

| Spec                                                                   | jsdom                                                                       | node (`// @vitest-environment node`) |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------ |
| `console.error` in a test                                              | exit 1, "Unexpected console.error in the test"                              | exit 1, same                         |
| `allowConsoleError()` + call; own `vi.spyOn(...).mockImplementation()` | exit 0, 2 passed                                                            | exit 0, 2 passed                     |
| `afterEach(() => vi.restoreAllMocks())` + call in a test               | exit 1, "Unexpected console.error in the test"                              | exit 1, same                         |
| call in `beforeAll`                                                    | exit 1, "Unexpected console.error outside the tests (beforeAll / afterAll)" | exit 1, same                         |
| call in `afterAll`                                                     | exit 1, same                                                                | exit 1, same                         |
| `window.location.reload()` in a test                                   | exit 1 (jsdom "Not implemented" caught)                                     | n/a                                  |
| same, with only `vi.spyOn(console, 'error').mockImplementation()`      | exit 1 (the spy does not reach `node:console`)                              | n/a                                  |
| same, with `allowConsoleError()`                                       | exit 0                                                                      | n/a                                  |

## Evidence of Completion

- `make check` (2026-12-04, coordinator): exit 0; backend 4140 passed, frontend 1881, shared 168, landing 103, api-playground 129, documentation 26, scripts 140.
- `pnpm --filter frontend test`: exit 0, 133 files, 1881 passed (10 new: 7 state cases, 3 copies).
- `vitest run --allowOnly=false --silent=false` in `packages/frontend`: exit 0, 133 files, 1881
  passed, no `stderr |` / `stdout |` block, no `[Vue warn]`, no `Not implemented`.
- `pnpm --filter api-playground test`: exit 0, 12 files, 129 passed.
- `pnpm --filter frontend typecheck`, `pnpm --filter api-playground typecheck`: exit 0.
- ESLint and `prettier --check` on the changed files: clean.
- `pnpm docs:build && pnpm docs:verify`: exit 0, "verify-dist: all checks passed"; the new anchors
  (`#неочікувании-console-error-у-тестах-frontend-і-api-playground`,
  `#unexpected-console-error-in-the-frontend-and-api-playground-tests`) exist in the built pages and
  the playground pages link to them.
- Golden path: a test that writes an unexpected `console.error` (or triggers a jsdom error) fails
  with the printed call; an expected one passes with `allowConsoleError()` or its own mock.
