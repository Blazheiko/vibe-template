# feat-402: pnpm template:add <module...> in a generated project

## State

In progress.

## Scope

The "feat-402" section of `docs/plan/template-simplification-f4-tasks.md`: `pnpm template:add`
in a project made by `make new-project` takes modules from the template version recorded in
`.template.json`, checks anchors, occupied files, `requires`, migration drift and (for
`postgres: external`) the pgvector matrix before writing, generates one new module migration at
the end of the chain, applies one undoable write plan (module files, migration, `.env.example`,
`.env`, `.template.json`), prints next steps by database mode; documentation in both locales.
