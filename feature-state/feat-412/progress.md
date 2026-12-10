# feat-412 — squash the base migrations

Task list: docs/plan/template-simplification-f4-tasks.md (feat-412).

## State

- Done 2026-12-10. The 13 base migrations are one `20261017193054_init`: drizzle-kit generate from the base schema
  (module schema files moved aside for the generation), then the hand-written `audit_events_no_update` trigger and
  function. Its snapshot keeps the id of the last base snapshot, so the module migrations (and their `prevIds`) are
  unchanged. ADR 0008 addendum (one-off exception, recreate local databases). Docs: the migration table of
  `backend/database.md`; links to removed migrations in other pages now point at `…_init`.
- The row and this file were added after the code (the branch started from the feat-411 branch).

## Evidence of Completion

- Fresh-database schema, old chain vs new (pgvector container, `.github/scripts/schema-catalog.sql` and
  `pg_dump --schema-only`): full — catalog 422 = 422 lines identical, dump identical once normalised (the
  column order of `password_reset_tokens.target_email`, the random `\restrict` lines); base (`new-project
PROFILE=base` of both trees) — catalog 254 = 254 identical, dump identical; trigger present; no `vector` in base.
- Migration drift: clean (`make check`).
- `make check`: exit 0 — backend 4288, frontend 2060, shared 171, api-playground 129, landing 103,
  documentation 34, scripts 231.
