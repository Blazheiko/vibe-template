# feat-451 progress

Review fixes for feat-445 (test data factories, PR #1274).

## State

In progress.

## Findings (reproduced on `dev` @ `a2f78b0f`)

1. Two `createFactories(import.meta.url)` in one file both return `u-<key>-1@test.local` first: counters live in
   the instance.
2. `factories-a.pg.test.ts` fails with `--sequence.shuffle.tests --sequence.seed=13`: it expects suffix `-1` in a
   test that may run after others.
3. The 1000th `nextPhone()` returns `…1000` (4-digit suffix): the limit is checked before the increment.
4. The collision spec reads `salt` only from a single-quoted literal and takes anything else as empty; the
   manual-insert spec matches the text `insert(users)` and misses an aliased import.
