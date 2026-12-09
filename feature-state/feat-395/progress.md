# feat-395 — DB helpers leave app/repositories for src/database (no behaviour change)

Status: review. Branch `refactor/feat-395-database-helpers`, from `origin/dev` at c11a1af5.

Baseline: `./init.sh` exit 0 (backend 4255, frontend 2020, api-playground 129, landing 103,
shared 171).

## Plan

1. `git mv` `app/repositories/transaction.ts` → `database/transaction.ts`, `db-errors.ts` (+ spec)
   → `database/db-errors.ts`, `repositories/audit/audit-clock.ts` → `database/db-clock.ts`
   (a read of the database clock, not a repository).
2. The repositories barrel stops re-exporting `withTransaction`, `DbExecutor`, `DbTransaction`,
   `currentTransactionId`, `transactionStatus`, `readClockTimestamp`; every importer and every
   `vi.mock` of the barrel that stubbed them moves to the `#database/*` module.
3. `layering.spec.ts`: the moved helpers keep the rules they had as files of `app/repositories`;
   the barrel exports nothing from `database/`; the helpers re-export no database module.
4. `gen:resource` template + docs (uk + en), backend-feature skill.

## Evidence of Completion

All on this branch, heavy runs under the shared lock.

- `make check` exit 0: backend 4259 (4255 + 4 new layering tests), frontend 2020, api-playground
  129, landing 103, shared 171, documentation 34, scripts 187.
- `make test-pg` (`PG_TEST_URL` pgvector/pgvector:pg16 on 5453, `REDIS_TEST_URL` redis:7-alpine on
  6403): 73 files, 734 passed, 0 skipped. `make test-redis` (same URLs): 22 files, 257 passed,
  0 skipped. Containers removed.
- `pnpm docs:build && pnpm docs:verify`: passed.
- `node --test scripts/gen-resource.test.mjs`: 28 passed (new assertion: the generated repository
  imports `DbExecutor` from `#database/transaction.js`).
- Golden path: `pnpm gen:resource demo-items` in a throwaway worktree of this branch; the generated
  repository imports `#database/transaction.js`; backend `tsc --noEmit` clean, eslint of the
  feature clean, its specs + layering.spec 41 passed; `--remove demo-items` left the tree clean.
- An earlier ad-hoc `vitest run` outside the lock (machine under load) timed out in the throttle
  contract specs; they pass alone (auth: 600/600) and in `make check`.
