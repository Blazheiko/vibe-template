# feat-392 — PG and Redis suites never touch a service when they are skipped

Status: in_progress. Branch `fix/feat-392-skipped-suites-no-io`, from `origin/dev` at eb9896e8.

## Finding (re-verified)

Vitest calls the factory of a skipped `describe` (also `describe.skipIf`) to list its tests.

- `notifications-retention.pg.test.ts` inserted a user at the factory top level: without
  `PG_TEST_URL`, `test:pg` wrote into whatever `PGSQL_*` points at (by default the dev database)
  or failed the file.
- 72 pg suites had async factories that `await import(...)` app modules. 11 of them load
  `#database/redis.js`, which connects on import: a skipped run opened Redis connections to
  `REDIS_HOST` (by default the dev Redis).

## Plan

1. `describeIf(ready)` (test-support/describe-if.ts): `describe.skipIf(!ready)` that does not call
   the factory of a skipped suite; every async factory goes through it.
2. Retention: the user insert moves into `beforeAll`.
3. Guard: `test-support/skipped-suites.spec.ts` (unit run), AST of every `*.pg.test.ts` /
   `*.redis.test.ts`, with fixtures.
4. `gen-resource` template, docs (uk + en testing.md).

## Evidence of Completion

(filled in below as the checks run)
