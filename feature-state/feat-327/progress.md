# feat-327 — progress

Spec: `docs/plan/typescript-hardening-2-spec.md` (feat-327). Branch `chore/feat-327-no-brand-cast-2`
from `origin/dev` @ `361d2f2e` (registry with feat-327 `in_progress`, #1037).

## State

Complete and verified; ready for `review`.

## What changed

- **`scripts/eslint-rules/no-brand-cast.mjs`** (stage 2):
    - `brandPredicate`: a written type predicate (`v is T`, `asserts v is T`) on a function,
      method, method signature or function type, where `T` is branded or has a brand in its
      fields, and the checked parameter carries no brand. Narrowing a value that already has the
      brand (`(v: UserId | null): v is UserId`) is allowed.
    - `unknownDoubleCast`: `x as unknown as T` / `<T><unknown>x` outside tests, also in
      constructor modules. Kept only as
      `// eslint-disable-next-line local/no-brand-cast -- <reason>`; a next-line directive for
      the rule without `-- <reason>` is reported (`missingReason`). A brand cast through
      `unknown` stays one report (`brandCast`).
    - `isOpaque` extended to `object` and records of unknown values (`Record<string, unknown>`):
      measured first, 0 extra reports (below).
    - The constructor modules (`CONSTRUCTOR_MODULES`) and test files (`TEST_FILES`) are decided
      by the rule from the file path, each entry documented: `shared/src/brand`,
      `shared/src/brands`, `backend/src/app/domain`, `backend/src/database/ids.ts`,
      `frontend/src/utils/ws-payload-guards.ts` (the WS payload guards). The root config lost its
      constructor-module `ignores` (test ignores stay).
- **Rule tests** (`no-brand-cast.test.mjs`, fixtures under `fixtures/packages/…` for a
  constructor module and a test file, fixture tsconfig includes `**/*.ts`): predicate in an
  allowed vs. a disallowed module, in a test file, on a non-branded type, on a type with a
  branded field, narrowing predicates, `as unknown as` with/without a reason, in test and
  constructor modules, casts from `object` / `Dict<unknown>`.
- **Configs:** `landing` and `api-playground` enable `local/no-brand-cast` (no findings); they and
  `frontend` use one `localRules` plugin object.
- **Finding (fixed):** `sentry-service.ts` `isAppError(value): value is AppError` trusted any
  object with `_tag` as an `AppError` (with its branded `retryAfterSeconds`). Replaced by
  `isTagged` (only `_tag` known, other fields checked where read); a tagged value with a
  non-string `message` now gives `'Unknown error'` instead of `'42'` (new spec case, red first).
- **Finding (fixed):** `main-service.testMiddleware` returned `middlewareData` (a record, always
  `{}`) as `string[]`, against `TestMiddlewareResponseSchema`; now `Object.keys(…)` (`[]`).
- `logger.ts`: `BackendLogger = Logger` (pino default levels) instead of
  `ReturnType<typeof pino>` (levels widened to `string`), so a child fits `HttpContext['logger']`
  without a cast.
- ADR 0007: one bullet about stage 2.

## `as unknown as` sites (non-test code, 15)

| #   | Site                                                           | Decision                                                     |
| --- | -------------------------------------------------------------- | ------------------------------------------------------------ |
| 1   | `api-playground/src/utils/base-api.ts` (`ws`)                  | rewritten: `result as T`                                     |
| 2   | `backend/.../repositories/auth/token-repository.ts`            | disable: one drizzle type for a union of tables              |
| 3   | `backend/.../routing/contract-registry.ts` `applyStrictPolicy` | rewritten: `as Type<T>`                                      |
| 4   | `backend/.../routing/define-raw-route.ts` `applyStrictPolicy`  | rewritten: `as Type<T>`                                      |
| 5   | `backend/.../ai/adapters/openai-text-adapter.ts`               | rewritten: annotated `const response: MinimalFetchResponse`  |
| 6   | `backend/.../auth/oauth-service.ts` `fetchJson`                | rewritten: `const data: unknown = await response.json()`     |
| 7   | `backend/.../auth/one-time-token.ts`                           | disable: `TInsert` (generic) holds these columns             |
| 8   | `backend/.../core/main-service.ts` `testMiddleware`            | rewritten: `Object.keys(middlewareData)` (bug, above)        |
| 9   | `backend/.../validate/adapters/arktype-adapter.ts`             | rewritten: `const result: unknown = schema(input)`           |
| 10  | `backend/.../validate/ws-message-validator.ts`                 | disable: ArkType infers payload differently from `WsMessage` |
| 11  | `backend/src/db/seed/describe-error.ts`                        | rewritten: `Reflect.get(err, field)` into `unknown`          |
| 12  | `backend/src/db/seed/drizzle-seed-store.ts`                    | disable: a transaction of a schema-less db                   |
| 13  | `backend/src/vendor/utils/context/http-context.ts`             | rewritten: no cast (logger type)                             |
| 14  | `backend/src/vendor/utils/context/ws-context.ts`               | rewritten: no cast (logger type)                             |
| 15  | `backend/src/vendor/utils/tooling/serialize-ark-schema.ts`     | disable: `props` is an ArkType internal, not typed           |

10 rewritten, 5 commented. One brand-predicate disable: `mfa-ticket.ts` `isMfaTicket` (each
branded field is checked by `isRowId`; the one place a stored ticket becomes an `MfaTicket`).

## Measurement: `isOpaque` on `object` / `Record<string, unknown>`

Rule run with the extension, before shipping it, one package at a time, extra `brandCast`
reports: backend + shared **0**, frontend **0**, landing **0**, api-playground **0**. Within the
0–3 bound of the spec, so the extension is shipped (sanity: a stdin probe with
`Record<string, unknown> as { id: UserId }` and `object as { id: UserId }` reports both).

## Evidence of Completion

- `node --test scripts/eslint-rules/*.test.mjs` → `tests 113, pass 113, fail 0`.
- Lint, one package at a time:
    - root `npx eslint packages/backend/src packages/shared/src scripts/eslint-rules` → 914 files,
      0 errors.
    - `packages/frontend`: `npx eslint .` → 403 files, 0 errors, 3 warnings (pre-existing
      Playwright warnings in `e2e/mock`).
    - `packages/landing`: 35 files, 0 errors, 0 warnings.
    - `packages/api-playground`: 53 files, 0 errors, 0 warnings.
- Typecheck: `pnpm typecheck` in backend, landing, api-playground → exit 0; frontend
  `vue-tsc --build --force` → exit 0.
- Tests: backend `vitest run` on the touched areas (observability, logger, context, tooling,
  ai adapters, oauth, one-time-token, mfa-ticket, core, routing, validate, db/seed,
  repositories/auth) → `Test Files 18 passed`, `Tests 318 passed`; api-playground `vitest run`
  → `Test Files 11 passed`, `Tests 120 passed`. New sentry spec case red first
  (`expected '42' to be 'Unknown error'`), then green.
- Prettier `--check` on the changed files: clean.
- **`make check`** (coordinator, 2026-12-02, after merging dev @ `6a4beb48` with feat-323; no
  conflicts, the feat-323 changes left the two kept casts in place): exit 0. lint 0 errors (3
  pre-existing frontend warnings); `check-bundle-graph: 845 modules`; `/login max 131.2 KB (uk),
budget 133.8 KB`; backend `Test Files 275 passed (275)`, `Tests 4130 passed (4130)`; frontend
  `131 / 1870`; landing `6 / 103`; api-playground `11 / 120`; shared `tests 167, fail 0`;
  scripts (incl. 77 no-brand-cast cases) `tests 121, pass 121, fail 0`.
- **`make test-pg`** (oauth-service and the logger type changed): `Test Files 72 passed (72)`,
  `Tests 731 passed (731)`, 0 skipped.

## Notes for Next Session

- feat-330 can make `isValidEntityId` a predicate: `shared/src/brand` is a constructor module.
