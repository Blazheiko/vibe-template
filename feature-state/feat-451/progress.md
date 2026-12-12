# feat-451 progress

Review fixes for feat-445 (test data factories, PR #1274).

## State

Done; PR open, evidence below.

## Findings (reproduced on `dev` @ `a2f78b0f`)

1. Two `createFactories(import.meta.url)` in one file both return `u-<key>-1@test.local` first: counters live in
   the instance.
2. `factories-a.pg.test.ts` fails with `--sequence.shuffle.tests --sequence.seed=13`: it expects suffix `-1` in a
   test that may run after others.
3. The 1000th `nextPhone()` returns `…1000` (4-digit suffix): the limit is checked before the increment.
4. The collision spec reads `salt` only from a single-quoted literal and takes anything else as empty; the
   manual-insert spec matches the text `insert(users)` and misses an aliased import.

## Evidence of Completion

- Each finding reproduced on `dev` before the fix (two instances → same first email; seed 13 fails the pair;
  1000th phone `…1000`), and fixed in `51fad0a4`.
- `test-support` specs: 5 files / 23 tests (incl. `factories.spec.ts`: shared sequence, salt, phones 001–999 and
  the refusal; AST self-checks for aliased / namespace / dynamic `users` and for unreadable salts).
- Factory pair against PostgreSQL: 6/6 in normal order and with `--sequence.shuffle.tests` seeds 13 and 7.
- `make test-pg`: 81 files / 745 tests passed, 0 skipped (same as feat-445).
- `make check` exit 0: backend 306 files / 4389 tests, frontend 148 / 2052, landing 6 / 103, root scripts 248.
- `pnpm docs:build && pnpm docs:verify`: passed.
