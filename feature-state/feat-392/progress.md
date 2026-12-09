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

All runs on this branch, under the shared lock. "No DB" runs: `PG_TEST_URL` / `REDIS_TEST_URL`
unset, `PGSQL_HOST=127.0.0.1 PGSQL_PORT=59999 REDIS_HOST=127.0.0.1 REDIS_PORT=59998`; once with
nothing listening, once with a TCP counter on both ports.

| run                                       | before (origin/dev)                                                                                                       | after                                   |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| `test:pg`, nothing listening              | rc=1, 1 failed (retention: `ECONNREFUSED 127.0.0.1:59999` on `insert into "users"`) / 72 skipped files, 727 skipped tests | rc=0, 73 skipped files, 6 skipped tests |
| `test:pg`, counter                        | PG 1, Redis 11 connections (11 files whose imports load `#database/redis.js`)                                             | PG 0, Redis 0                           |
| `test:redis`, nothing listening / counter | rc=0, 22 skipped files, 257 skipped tests; 0 / 0                                                                          | rc=0, 22 skipped, 257 skipped; 0 / 0    |

- `make check`: clean (backend 285 files / 4247 tests, frontend 142 / 2020, shared 171, landing 103,
  api-playground 129, documentation 34, scripts 186).
- `make test-pg` (pgvector/pgvector:pg16 on 5448, Redis 7 on 6398, both URLs set): 73 files / 734
  tests passed, 0 skipped (retention suite included).
- `make test-redis`: 22 files / 257 tests passed, 0 skipped.
- `pnpm docs:build && pnpm docs:verify`: passed.
- Guard: `skipped-suites.spec.ts` reports the origin/dev retention and harness files (async factory
  outside `describeIf`, awaits at the factory top level); passes on the branch.
- `node --test scripts/gen-resource.test.mjs`: 27 passed.
