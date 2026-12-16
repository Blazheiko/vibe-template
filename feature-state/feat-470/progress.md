# feat-470: mockContract

Task list: docs/plan/template-simplification-f6-tasks.md (section feat-470).

## State

- Done 2026-12-16. `e2e/mock/mock-contract.ts`: `mockContract(api, contract, data, options)`. The method and the path come from the contract (`params` for its `:name`, `query: true | 'optional' | '<text>'`), only the method of the contract is answered (`api.answer` got a `method` option), `status`, `delayMs`, `onRequest` are options; `data` is typed by `ResponseOf<contract>` with the branded ids and dates as plain text (`Wire<T>`), so a spec cannot fake a field the contract lacks. The module imports no Playwright runtime and only types from `shared`, like `fixtures.ts`.
- Migrated: admin-users, admin-audit-log, admin-mfa-reset, admin-knowledge-base, admin-tables, admin-staff-mfa, notifications, page-scroll (their fixed answers). What depends on the request stays a `page.route` (a page by its cursor, a first call refused, the notification history in page-scroll / notifications, the MFA reset with its call counter, the login and MFA specs): 33 `mockContract` calls now, the rest of the specs still use `api.answer` / `page.route`.
- Not done: the ESLint rule against a new hand-written `page.route('**/api/…')` in `e2e/mock` (the specs that remain would all fail it); the rule is written in `documentation/backend/testing.md` (both locales).

## Evidence of Completion

- `make check`: exit 0 (frontend 2168 tests, backend 4632, landing 103); `/login` 144.7 of 147.5 KB.
- `pnpm --filter frontend test:e2e`: 279 passed. Base project (`profiles.sh new base` then `profiles.sh e2e`): 246 passed, 11 skipped, 0 failed (the module contracts a base spec names are in `shared`).
- `src/__tests__/mock-contract.spec.ts` (7): the path (params encoded, query `true` / `'optional'` / text, a missing `:param` fails), the call to `api.answer` (path, status, method, delay, hook, query), and the types (`Wire` makes an id plain text; a missing `:param` option and an unknown field do not compile, checked with `@ts-expect-error`).
- Typing found two loose fixtures to fix (`role: 'user'` widened to `string`; the notification item is a union by kind, so one helper per kind).
- Not clicked through in a browser.

## Notes for Next Session

- A new fixed answer of the API in a mock spec: `mockContract(api, someContracts.route, data, { params, query })`; an answer that depends on the request stays `page.route`. feat-471 (the screen generator) writes its mock-e2e with it.
