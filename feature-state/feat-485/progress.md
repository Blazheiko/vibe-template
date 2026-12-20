# feat-485 — Explicit e2e network checks and UI test helpers

## State

Implemented on chore/feat-485-e2e-network-ui-helpers from origin/dev 5cfe5fe9; PR open, not merged.

Baseline: `./init.sh` failed only on load. `auth-fields.spec.ts` "AuthModalShell.vue has no raw text <input>" timed out after 577966 ms, and vitest workers timed out at start (2138/2139 otherwise). The spec passes alone (7/7). The gate was the later clean `make check` below.

## What changed

- `packages/frontend/e2e/mock/network.ts`: `expectRequests(page, expected, action, { exclusive })` and `requestOf(contract, params)`. Each expectation is `{ method, path, times = 1, status }`. `exclusive` is the request budget. No fixed waits: the action ends with the UI result.
- `mock-contract.ts`: `times` option (one-shot answers, counted per method inside `api.answer`, so another method does not use them up). `mockContractError(api, contract, status, error, options)` gives the canonical error body.
- Double-click and API-error tests: login (dblclick plus clicks on the disabled button), profile (dblclick, Enter twice, 503), password change (dblclick, 422 then a retry that succeeds), role dialog / useApiForm (dblclick, 409 last_admin with no list re-read, then a retry), KB article form (dblclick, 500), and the `gen:screen` template (500 once with no re-read, then dblclick gives one create and one re-read).
- Budget: going from the audit log to the user list sends exactly one `GET /admin/users`, measured after app start.
- Lookups: `e2e/mock/locators.ts` (`appHeader`, `accountSection`) replaces `.app-header`, `#sessions`, `#password` and `#notifications`. `topOf(locator)` replaces the selector version; fragment-landing specs keep `#id`. `formError` is now `getByRole('alert')` and `fieldError` is `[id="<id>-error"]` (the aria-describedby target), replacing `.form-error` and the XPath. `src/__tests__/dom.ts` `buttonByText` replaces the hand-rolled lookups in 4 unit specs; `?.trigger('click')` could click nothing.
- Docs: testing page (both locales) and adding-a-screen (both locales).

## Evidence of Completion

- `make check`: exit 0. frontend 161 files / 2177 tests, backend 331 / 4633, shared 177, landing 103, documentation 51, root scripts 325; all passed.
- `pnpm --filter frontend test:e2e`: 288 passed (5 workers, chromium + mock).
- Stability: admin-users, account-profile, admin-knowledge-base and login with `--repeat-each=5` at 5 workers: 205 passed, 0 flaky.
- Red check: without the busy guard (useApiForm guard plus the dialog's disabled/guard) the role double-click test fails with 2 PATCH vs 1. Without `:loading`, the password test fails. Sources restored.
- Generated screen: `pnpm gen:resource gadgets && pnpm gen:screen gadgets`. The e2e tsconfig typechecks, eslint is clean, unit 11/11 and mock e2e 3/3 pass. Both removed with `--remove`.
- `node --test scripts/gen-screen.test.mjs`: 15/15.
- `pnpm docs:build && pnpm docs:verify`: verify-dist all checks passed.
- Golden path: no visible UI change (tests and helpers only), so no screen to check by hand.
