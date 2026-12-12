# feat-445 progress

Test data factories for PG suites (Ф5, first feature; plan: `docs/plan/template-simplification-f5-tasks.md`,
PR #1273).

## State

In progress.

## Inventory (2026-12-12, `dev` @ `a7a7e7d5`)

- `insert(users)` / `insert(schema.users)`: 66 + 3 calls in 60 PG test files.
- Other tables with manual inserts in ≥ 3 files: `smsAuthChallenges` (6), `passwordResetTokens` (6),
  `notifications` (5), `pushSubscriptions` (4, module `push`). Not given factories in this feature: their
  inserts set the very columns under test (token hash and expiry, flow, metadata, code hash), two of the
  notification files test constraints, two insert in bulk, and `push` is a module (base test-support must not
  import it). Recorded as a possible follow-up.
- Exceptions kept as manual inserts: `database/users-role-schema.pg.test.ts` (the CHECK constraint under
  test), `vendor/utils/errors/scrub-error.pg.test.ts` (an intended unique violation; vendor specs must not
  reach `app/` through the factories).
