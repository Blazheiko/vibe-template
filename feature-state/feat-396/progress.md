# feat-396: Playwright mocks of the auth user follow the shared contract

## State

In progress.

## Scope

- `packages/frontend/e2e/mock/support.ts`: `SIGNED_IN.user` lacks `createdAt`, `updatedAt`,
  `emailVerified`; `LoginResponseSchema` rejects it (review of PR #1197).
- Every hand-written session user and auth/init answer in `packages/frontend/e2e` follows its
  shared schema; the shared fixtures live in a module without the Playwright runtime and are
  validated by a Vitest spec (with a negative control).

## Evidence of Completion

Pending.

## Notes for Next Session

None.
