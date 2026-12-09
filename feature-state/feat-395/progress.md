# feat-395 — DB helpers leave app/repositories for src/database (no behaviour change)

Status: in_progress. Branch `refactor/feat-395-database-helpers`, from `origin/dev` at c11a1af5.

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

(filled in as the checks run)
