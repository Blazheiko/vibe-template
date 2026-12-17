---
name: db-migration
description: >
    Changes an existing PostgreSQL table of the backend (Drizzle 1.0, folder-per-migration): a
    column, an index, a constraint, a relation, then the migration, the layers that read it, the
    PG tests and the docs. Use it when the user asks to add, change or drop a column, an index or a
    constraint on a table that exists. A new resource with its own table is the backend-feature
    skill.
---

# Database migration

Sources of truth: `documentation/en/backend/database.md` ("In brief, by example: adding a column",
"Migrations", "Branded ids", "How to change the schema"; UA twin `documentation/backend/database.md`)
and the Toolchain notes of `AGENTS.md`. If they and this skill disagree, they win: tell the user
the skill is stale.

## Step 0: Process

A `feat-XXX` feature on its own branch (`docs/agents/workflow.md`). A migration is public backend
behaviour: its docs change in the same PR (step 6).

## Steps

Each step is done when its check holds.

1. **Schema.** Change the table in `packages/backend/src/database/schema.ts`, or for a module's
   table in `database/modules/<name>.ts`; relations in `database/relations.ts` through
   `defineRelations`. A column that holds a row id carries its brand with `.$type<…>()` from
   `database/ids.ts`. Done: `pnpm typecheck` lists the places the change reaches.
2. **Migration.** `make db-generate ARGS="--name <change>"`, then read the generated `migration.sql`.
   A migration already on `dev` is never edited: the change is a new one. A migration of this
   branch that is not merged yet may be deleted and generated again. Done: the SQL does what the
   change says and nothing else.
3. **Existing rows.** A `NOT NULL` column on a table with data needs a `default`, or a hand-written
   backfill in the same `migration.sql` before the constraint; a new unique index needs the
   duplicates resolved first. Done: the migration applies to a database that has rows
   (`make db-migrate` on a seeded local database).
4. **Layers**, in order: the repository; the transformer (an allow-list: a new field reaches the
   client only when it is listed); the response and request schemas in
   `shared/src/features/<name>/`. Done: `pnpm typecheck` is clean and the route specs pass.
5. **Checks.** `make check-migration-drift` and `make test-pg` with `PG_TEST_URL` set. Done: drift is
   clean and the `test-summary:` line shows the PG tests executed, not skipped.
6. **Docs**, both locales: the migration table in `database.md` when the change is notable, and the
   domain's page (the `docs-page` skill). Done: `pnpm docs:build && pnpm docs:verify` passes.
