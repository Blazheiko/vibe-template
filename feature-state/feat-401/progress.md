# feat-401: make new-project NAME=... PROFILE=base|full

## State

In progress.

## Scope

The "feat-401" section of `docs/plan/template-simplification-f4-tasks.md`: `make new-project`
creates a project in a separate directory (the template checkout stays unchanged), applies the
profile with a consistent migration chain, writes `.template.json`, sets `POSTGRES_IMAGE` by the
installed modules, keeps the landing pgvector mention only in `full`, renames the template by a
documented rule, empties the registry, generates secrets; the Git history decision; the
"New project" documentation page (uk + en) and the Makefile target.
