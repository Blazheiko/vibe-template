---
sidebar:
    group: first-day
    order: 75
    label: '8. Adding a module: template:add'
---

# Adding a module: `pnpm template:add`

`pnpm template:add <module…>` puts modules of the template into a project made by [`make new-project`](/en/guide/new-project), for example `ai` and `support` into a project made with `PROFILE=base`. It changes only files: the module code and its registrations, a new migration, the env files and `.template.json`. The database is changed afterwards by `db:migrate` and `db:seed`. Code: [`scripts/template-add.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/template-add.mjs).

```bash
pnpm template:add ai support
pnpm template:add ai support --from ../vibe-template   # a local checkout of the template
make template-add ARGS="ai support"                     # the same through make
```

| Option              | What it does                                                                                                                                                                |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<module…>`         | the modules to add, in any order (the ones a module requires go first). A module that requires another needs it installed already or added in the same command              |
| `--from <checkout>` | takes the template from a local Git checkout that holds the commit of `.template.json`; without it the commit is fetched from `template.repository` (`git fetch --depth 1`) |
| `--root <project>`  | the project to change; without it, the project the script belongs to                                                                                                        |

## Where the module comes from

Only from `.template.json` of the project ([its format](/en/guide/new-project#template-json)):

- **the template version**: `template.repository`, `template.commit` and `template.tree`. The module is taken from that commit, and only when its tree is `template.tree`, the tree of the copy the project was made from: a commit of another revision is refused before any change. A record without `template.tree` is refused too: add it (`git rev-parse <template.commit>^{tree}` in a template checkout). That commit, not the current `dev` of the template, is what fits the code the project was made from. The template is extracted into a temporary folder and renamed to the project by the rule of `new-project` (`project.name`, `project.repository`);
- **the modules already installed**: `modules`. The profiles file of the template is not read;
- **where the database lives**: `postgres`, `compose` or `external` (below).

## Checks before anything is written

Any problem stops the command, and nothing is changed: not the tree, not `.template.json`.

1. The module names: known to the template at that commit, not installed yet.
2. `requires`: `template:add support` alone stops with `support requires ai: add ai first, or together (add ai support)`.
3. The slots (`// @module-imports`, `// @module-slot <name>`) are in place, exactly once, and do not hold the module's lines yet; the module's files are not taken in the project; the edits of base text (pgvector on the landing, the README) find their text exactly once.
4. **The migration drift**: drizzle-kit generates into a copy of the migrations, as in [`gen:resource`](/en/backend/gen-resource). The Drizzle schema of the project has to match its migrations, or the new migration would take in changes that are not the module's.
5. **pgvector of an external database** (`postgres: external`, a module with `infrastructure.postgres: "pgvector"`, i.e. `support`): the command connects to the database of `packages/backend/.env` (`PGSQL_*`; the environment wins) and finds which case of the matrix it is in, as the module's own SQL does in `db:migrate`:

| Case                                                                         | What the command does                                                  |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| 1. `vector` is not in `pg_available_extensions` (no pgvector on the server)  | stops: install pgvector on the server (a managed service: enable it)   |
| 2. available, not installed in the database, and the role may not install it | stops: ask the database administrator to run `CREATE EXTENSION vector` |
| 3. installed in the database, or the role may install it                     | goes on; `db:migrate` installs it when it is not there yet             |

Whether the role may install it is tried, not guessed: `CREATE EXTENSION vector` in a transaction that is rolled back, so the database is left as it was. With `postgres: compose` this check is not made: the running service is still the old image (`postgres:16` without pgvector), and the image is what the command changes; `db:migrate` checks after the service is recreated.

## What is written: one plan

Everything goes into one plan, applied all or none ([`scripts/change-plan.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/change-plan.mjs)): on a failure half-way every step is undone; a path the process cannot write (permissions) is refused before the first change; if putting a step back fails anyway, the other steps are still put back and the error lists each failed one, to restore by hand (`git status`, `git checkout`, `git clean`).

- the module files, its lines in the slots and its edits of base text ([Module manifests](/en/backend/modules)), and its manifest `modules/<name>/module.json`, whose `migrations` names the new migration;
- **a new migration per module**, at the end of the chain, with the current timestamp: drizzle-kit generates it from the module's schema (`database/modules/<name>.ts`) in a temporary copy of the project, and the module's own SQL (the manifest's `sql`: for `support` the pgvector check and `CREATE EXTENSION IF NOT EXISTS vector`) comes first in it. The migrations of the template are not copied (their timestamps are older than the project's last migration), and the existing migrations are not changed;
- the module's package dependencies (the template's version) and scripts in their `package.json`;
- the module's variables in their example file (`packages/backend/.env.optional.example`): back where they were in the template when the file is as `new-project` left it, otherwise at its end;
- `POSTGRES_IMAGE` in `packages/backend/.env.example`, by the modules installed after the command: `pgvector/pgvector:1.0.0-pg16-trixie` with `support`;
- `packages/backend/.env`, if it exists: only `POSTGRES_IMAGE` (with `postgres: compose`) and the module's variables that belong to `.env.example`; every other value stays;
- `.template.json`: `modules` gets the new modules; `profile` stays the starting set.

The written text files are formatted with the project's Prettier. A project made with `base` plus `template:add ai support oauth pwa push sentry themes` (every module of `full`) has the same files as one made with `full`, but for the names of the module migrations (tested in [`scripts/template-add.test.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/template-add.test.mjs), which stays in the template).

## After the command

The command prints the steps by `postgres`:

```bash
# postgres: compose
pnpm install          # the dependencies of the modules
docker pull pgvector/pgvector:1.0.0-pg16-trixie   # a stale local image logs a collation mismatch
make services-up      # recreates PostgreSQL on the new POSTGRES_IMAGE, the same data volume
make db-migrate       # the module migrations
make db-seed          # the module seed data (the support prompts); again: no duplicates

# postgres: external: the image and the service are not the command's to change
pnpm install
make db-migrate
make db-seed
```

`pgvector/pgvector:1.0.0-pg16-trixie` opens the data volume of `postgres:16` (the same major version), so the users and the demo admin stay. A managed database (Dokploy, a cloud service) needs pgvector on the server before `support`: the check above stops the command until it is there. The module seed is idempotent (the prompts are inserted with `onConflictDoNothing` by `type`).

## Acceptance

Run by hand, and nightly by [`profiles.yml`](https://github.com/Blazheiko/vibe-template/blob/main/.github/workflows/profiles.yml) (job `base + template:add`), on a project made with `base` on `postgres:16`, with the demo admin created: `template:add support` stops on `requires`; `template:add` of the modules of `full` that `base` lacks (now `ai support oauth pwa push sentry themes`) changes only files; the service is recreated on the image of `.env` with the same volume and the demo admin is still there; `db:migrate`, then `db:seed` creates the prompts and a second `db:seed` adds none; on start `promptService.load()` reads the prompts and the routes of the modules (`ai`, `support`, `oauth`, `push`) answer, and the frontend build has the Sentry SDK chunk, `service-worker.js` and the rules of the extra palettes. The schema of that database matches a fresh database of a `full` project (tables, indexes, constraints, extensions, triggers; the column order and the migration names are not compared). For `external`, cases 1 and 2 stop the command with the tree unchanged, and case 3 writes and `db:migrate` passes.

::: warning Plan

- Taking a module out of a project (`template:strip`) is not in the first slice: modules are stripped only by `new-project`, for an empty database.
- `requires` are not added by themselves: name them in the command.
  :::
