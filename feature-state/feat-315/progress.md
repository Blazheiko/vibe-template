# feat-315 — Backend: decode Redis session and MFA ticket records

Spec: `docs/plan/typescript-hardening-spec.md` (stage 3).

## State

Done, ready for review.

## Changes

- `shared/mfa`: `isSessionAuthState(value): value is SessionAuthState` (plain guard, no schema
  library, like the rest of `session-auth.ts`).
- `vendor/utils/session/session-record.ts` (new): `decodeSessionRecord(raw)` — JSON → `unknown`
  → shape check (`id`, `createdAt`, `updatedAt?`, the known `data` fields: row-id `userId`, the
  token strings, `pending`, `device`, `auth`; other keys of the open `SessionData` allowed) →
  `SessionInfo | null`; `isSessionDevice` shared with the MFA ticket plan. One warning on a bad
  record, never the record (the parser's message quotes the input, so `err` is not logged).
- `redis-session-storage.ts`: the six `JSON.parse(...) as SessionInfo` replaced by the decoder
  (`readStoredSession`, `getSession`, the update and consume compare-and-set paths).
- `ws-session-auth.ts`: the same decoder; a bad record answers `missing` before the
  sessionToken lookup.
- `mfa-ticket.ts`: `parseTicket` checks the whole ticket (state, ids, binding, origin, first
  factor, redirect, pending OAuth link, failures, reservations, settled, failedAttempts,
  completion fields, plan with device and auth, effects) through type predicates — no cast to
  `MfaTicket` / `LoginPlan` left. Lua's cjson empty-object-for-empty-array is normalized
  (lists and a plan's `amr`).
- `local/no-brand-cast`: a cast whose value is `any` / `unknown` (looking through
  `as unknown` steps) to a type with a brand in a field at any depth is reported. Callables
  and methods are not walked (library objects: Drizzle tables, ArkType schemas, transactions).
  A known value through `as unknown as T` stays allowed: a type-system workaround, not data of
  unknown shape (token-repository, one-time-token, drizzle-seed-store). On `main`'s
  `mfa-ticket.ts` it reports line 304 (`JSON.parse(raw) as MfaTicket`); on this branch, 0 hits.
- frontend `useBroadcastHandler.ts`: the guard is already a type predicate, so the payload cast
  after it is gone (the extended rule reported it).
- `documentation/backend/auth.md` (uk, en): the fail-closed reading of session and ticket
  records.

## Deviation from the spec

- The spec said "validation through the existing validator abstraction (ADR 0001)". The session
  decoder lives in `vendor/`, which ADR 0001 keeps free of ArkType, and `session-auth.ts` is
  "plain data, no schema library"; so the checks are hand-written type predicates.
- The binding of a ticket is checked as a non-empty string: the fixtures of the Redis tests
  use short bindings, and a stored binding is only ever compared with `mfaBindingOf` output.

## Evidence of Completion

- Red first: the new storage, WS, ticket and rule tests failed before the change (storage: all
  broken-record cases returned a session; WS: 2 shapes opened a socket; ticket: 17 shapes
  returned a ticket; rule: 10 new invalid cases passed).
- `make check` green locally (backend 4075, frontend 1859, landing 103, api-playground 115;
  eslint-rule and scripts tests 44 passed).
- Redis suite on a throwaway `redis:7-alpine` container (port 6390):
  `REDIS_TEST_URL=redis://127.0.0.1:6390 vitest run --config vitest.redis.config.ts` —
  22 files, 236 tests passed, 0 skipped.
- After merging main (feat-313/314 in): `make check` green (backend 4076, frontend 1859,
  landing 103, api-playground 115; rule tests 44); `pnpm docs:build && pnpm docs:verify` passed.
