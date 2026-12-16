# feat-472 — F6 review corrections

## State

The fix branches from origin/dev at 912b8548. The first sandboxed migration check failed to bind the tsx IPC socket. A clean ./init.sh outside the sandbox passed.

## Changes

- The first page owns the cursor during a quiet refresh. Compile-only tests cover required inputs, GET cursor pages, and non-HTTP contracts.
- Generated screens show pagination and deletion errors, preserve rows, and allow another delete attempt. Tables mark column headers and announce loading more.
- Contract mocks check the full pathname and query separately. An explicit wildcard id consumes one non-empty segment.
- The existing nightly profile e2e step exercises generated products in disposable projects. The separate screen command runs only that check.

## Evidence of Completion

- Verified the regression before the fix. An extra request aborted the quiet refresh. Missing error and accessibility markup failed three additional assertions.
- All 279 frontend Playwright tests passed. Five notification navigation cases caught literal wildcard handling in the first run. An additional matcher regression test and the full rerun verified the fix.
- Both base and full projects passed generation, frontend typecheck, i18n, 8 generated unit tests, mock CRUD, live Chromium CRUD on isolated PostgreSQL and Redis, and screen removal. The live test used the actual UI to create a product, edit it, reload, verify the new title and delete the row.
- git diff --check passed.
- make check passed, including 2,172 frontend, 4,632 backend, 103 landing and 275 script tests. ESLint reported five pre-existing Playwright warnings. The i18n check reported 16 unused keys.
- A separate mock Playwright run with API_PATH_PREFIX=/v2/backend/ passed the knowledge-base dialog case.
