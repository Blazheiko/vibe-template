# feat-340 — Drizzle schema checked against the migration snapshots

Plan: [docs/plan/testing-improvements-tasks.md](../../docs/plan/testing-improvements-tasks.md) → feat-340 (T2–T5); analysis 3.3 in [docs/testing-analysis-2026-12-03.md](../../docs/testing-analysis-2026-12-03.md).

## State

T2–T5 done; the target is part of `make check`. Waiting for the serial `make check` (coordinator), then review.

## How it works

`packages/backend/src/scripts/check-migration-drift.ts` (`pnpm --filter backend db:check-drift`, root `pnpm check:migration-drift`, `make check-migration-drift`):

1. Hashes `src/drizzle/migrations` (relative paths + bytes, sorted).
2. Copies it into `mkdtemp(os.tmpdir(), 'migration-drift-')/migrations` and writes `drizzle.config.mjs` there: `{ schema: <abs schema.ts>, out: <copy>, dialect: 'postgresql' }`, no imports, no `dbCredentials`, so `resolveDatabaseConfig()` and `.env` are never read.
3. Runs `node node_modules/drizzle-kit/bin.cjs generate --config <temp>` with stdin closed, a reduced env (PATH, HOME, TMP*, NO_COLOR), a 120 s timeout.
4. A new folder in the copy → prints its `migration.sql`, exit 1. Non-zero exit of drizzle-kit (e.g. a rename it would ask about: `missing_hints`, exit 2) → prints its output, exit 1.
5. Removes the temp dir in `finally`; re-hashes the real migrations directory and fails if it changed.

Pure helpers (`listEntries`, `newEntries`, `hashTree`, `driftConfigSource`) are in `migration-drift.ts` with `migration-drift.spec.ts` (10 tests).

## Files modified

- `packages/backend/src/scripts/check-migration-drift.ts` (new) — the CLI.
- `packages/backend/src/scripts/migration-drift.ts` (new), `migration-drift.spec.ts` (new) — helpers and their unit tests.
- `packages/backend/src/scripts/README.md` — row for the script.
- `packages/backend/package.json` — `db:check-drift`.
- `package.json` — `check:migration-drift`.
- `Makefile` — target `check-migration-drift` (in `.PHONY`, with `## description`), added to `check` after `check-cold-start`.
- `AGENTS.md` — `make check` description.
- `documentation/backend/testing.md`, `documentation/en/backend/testing.md` — section "Схема і міграції" / "Schema and migrations": what it checks, limits (hand-written SQL such as the `20261120113018_audit_events` triggers is not compared; the PG suite covers it).
- `documentation/reference/make.md`, `documentation/en/reference/make.md` — `check` list and a `check-migration-drift` row.
- `documentation/reference/scripts.md`, `documentation/en/reference/scripts.md` — root `check:migration-drift` and backend `db:check-drift` rows (Prettier realigned the tables).
- `documentation/guide/workflow.md`, `documentation/en/guide/workflow.md` — `make check` step list.

## Control runs (T3)

Clean tree, three runs in a row (`make check-migration-drift`): each prints `No schema drift: schema.ts matches the migration snapshots.`, exit 0; wall time 1.78 s (first, cold), 0.97 s, 0.99 s. Also exit 0 with `env -i PATH="$PATH" HOME="$HOME"` (no database env at all).

Temporary column `driftProbe: varchar('drift_probe', { length: 10 })` in `users`, no migration:

```
Schema drift: src/database/schema.ts differs from the migration snapshots.
drizzle-kit generate would add:

-- 20261203200152_secret_toad_men/migration.sql
ALTER TABLE "users" ADD COLUMN "drift_probe" varchar(10);
Add the migration: make db-generate (pnpm --filter backend db:generate).
make: *** [check-migration-drift] Error 1
```

Temporary index `index('users_drift_probe_idx').on(table.createdAt)` on `users`:

```
-- 20261203200201_elite_rumiko_fujikawa/migration.sql
CREATE INDEX "users_drift_probe_idx" ON "users" ("created_at");
```

exit 1.

Temporary rename of the `avatar` column to `avatar_url` (drizzle-kit would ask rename/create): no hang, 1.3 s, `drizzle-kit generate failed (exit code 2)` with the `missing_hints: 1 unresolved decisions` output printed, exit 1.

After every run: `git status --short packages/backend/src/drizzle/migrations` empty, no `migration-drift-*` left in `$TMPDIR`; the temporary schema edits were reverted with `git checkout`.

## Other checks run

- `pnpm --filter backend exec vitest run src/scripts/migration-drift.spec.ts`: 10 passed.
- `pnpm --filter backend typecheck`: clean.
- `eslint` on the three new files: clean. `prettier --check` on changed files: clean.
- `make verify-makefile`: 56 targets OK.
- `pnpm docs:build && pnpm docs:verify`: `verify-dist: all checks passed`.

## Evidence of Completion

- make check (2026-12-04, coordinator): exit 0; `No schema drift`; backend 4140 passed, frontend 1871, shared 168, landing 103, api-playground 122, documentation 26, scripts 133.
- Control runs: see above (3× clean pass, column / index fail with SQL, rename fails without hanging, migrations directory clean).
- Manual verification: the control runs above are the golden path (no UI).

## Notes for Next Session

Run `make check` serially; on green, set `review`. The plan checkboxes in `docs/plan/testing-improvements-tasks.md` are not ticked here.
