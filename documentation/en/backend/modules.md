---
sidebar:
    group: backend
    order: 35
    label: Module manifests
---

# Module manifests and profiles

A module (see [Architecture, "Modules"](/en/backend/architecture#modules-app-modules)) is described by data: a manifest [`modules/<name>/module.json`](https://github.com/Blazheiko/vibe-template/tree/main/modules) lists everything that belongs to it, and a script takes the module out of a tree or puts it back from the template. There is no plugin system: the manifest only names files and lines that already exist. Code: [`scripts/modules.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/modules.mjs).

Seven modules have manifests: `ai`, `support` (requires `ai`), `oauth` (sign-in through OAuth providers), `push` (web push subscriptions and delivery), `sentry` (error reports of the backend and the frontend to Sentry), `pwa` (the service worker and the install item; `push` requires it) and `themes` (the extra palettes); what `oauth`, `push` and `sentry` add to the base goes through the [ports and slots](/en/backend/architecture#modules-app-modules). A module adds its queue job types at the `queue-jobs` slot of the registry [`app/queue/jobs/index.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/queue/jobs/index.ts) through its `queue-jobs.ts`: `oauth` adds the provider link mail `oauth.verify-link`; without the module the type is not registered, and rows of it left behind are never claimed. A module without tables (`pwa`, `sentry`, `themes`) has no migration, and `template:add` generates none for it.

## The manifest

| Field            | What it holds                                                                                                                                                                                                        |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`           | the name of the module, the same as its folder in `modules/`                                                                                                                                                         |
| `description`    | one sentence                                                                                                                                                                                                         |
| `requires`       | the modules it needs: `support` → `["ai"]`, `push` → `["pwa"]`                                                                                                                                                       |
| `files`          | its files and folders, from the repository root (a folder ends with `/`): backend (its tables in `database/modules/<name>.ts` included), frontend, tests, e2e                                                        |
| `slots`          | its lines in the assembly points: `{ file, slot, lines, after? }`; `slot` is the name of `// @module-slot <name>`, or `imports` for `// @module-imports`; `after` names the modules whose block comes before its own |
| `edits`          | `{ file, with, without }`: base text that names the module, and the text without it; `support` names pgvector on the landing (`packages/landing/src/content/{en,uk,pl}.ts`)                                          |
| `env`            | `{ file, variables }`: its env variables and the file that documents them (`.env.optional.example`)                                                                                                                  |
| `packages`       | `{ "<package.json>": { dependencies, scripts } }`: the packages and scripts only it uses                                                                                                                             |
| `migrations`     | its migration folders ([ADR 0008](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0008-module-migrations-split.md))                                                                                    |
| `sql`            | its own SQL outside the Drizzle snapshot (for `support`: `pgvector.sql`, which opens its migration)                                                                                                                  |
| `infrastructure` | what it needs from the infrastructure: `support` → `{ "postgres": "pgvector" }` (`POSTGRES_IMAGE` with pgvector)                                                                                                     |
| `docs`           | the documentation pages that belong to it                                                                                                                                                                            |
| `inBase`         | `{ path, what }`: what of the module still lives in base files (contracts in `shared`, permissions, locale texts)                                                                                                    |

A module takes one block in each slot, right under the anchor; several modules' blocks follow each other there. Without `after`, a block goes right under the anchor; with `after`, after the last block of a module it names, so the order does not depend on the order in which modules are added (in `routes`, `support` comes before `ai`; in `config`, `ai` before `support`).

## Profiles

[`modules/profiles.json`](https://github.com/Blazheiko/vibe-template/blob/main/modules/profiles.json) is the one list of the modules of each profile: `base` — none, `full` — `ai`, `support`, `oauth`, `pwa`, `push`, `sentry` and `themes`. Only [`make new-project`](/en/guide/new-project) reads it; a generated project records its actual modules in `.template.json` and has no profiles file (its check skips the profile rules). Every profile must hold the modules its modules require, and `full` every module. A part of the application that has no manifest yet stays in both profiles.

## The check: `make verify-modules`

Part of `make check` (`check-static`), pnpm equivalent `pnpm modules:check`. It fails when:

- a path a manifest names does not exist, or a file belongs to two manifests (an entry inside another's folder counts);
- a file under `packages/backend/src/app/modules/<name>/` or `packages/frontend/src/modules/<name>/` is not in the manifest `<name>`;
- a slot is not exactly once in its file, or the module's lines are not right under it (among the blocks of the other modules of that slot);
- the text of an edit is not in its file exactly once (`with` while the module is in the tree, `without` once it is not);
- an env variable, a package dependency or a script is not where the manifest says;
- `requires` names an unknown module or makes a cycle; a profile names an unknown module or lacks one its modules require; `full` lacks a module.

The boundary rules ([`layering.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/architecture/layering.spec.ts), [`module-boundary.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/__tests__/module-boundary.spec.ts)) read the files and `requires` of each module from the manifests. A module reaches a module it requires through its `index.ts`, or its tables (`database/modules/<name>.ts`): the `support` seed writes the prompts of `ai`. The base tests that list the whole application (routes, contracts, jobs, env checks, menu, admin pages) leave out what a module not in the tree would add.

## Taking a module out and putting it back

```bash
node scripts/modules.mjs strip support --root <tree>
node scripts/modules.mjs add support --from <template> --root <tree>
```

- `strip` removes the module's `files`, its lines in the slots (and the folders left empty), and turns its edits back to the text without it. It stops while a module left in the tree requires one being removed (`strip ai` with `support` in place).
- `add` copies the module's files from the template tree and puts its lines back into the slots and makes its edits again. The manifests come from the template. It stops when a module it requires is neither in the tree nor added together (`add support` without `ai`), when one of its files is already taken, or when a slot is missing or already holds its lines.
- Both are file operations: no database. Everything is checked before the first write, then applied all or none: on a failure half-way every step is undone (changed files get their bytes back, new files and folders go, deleted ones come back); a path the process cannot write (permissions) is refused before the first change; if putting a step back fails anyway, the other steps are still put back and the error lists each failed one, to restore by hand (`git status`, `git checkout`, `git clean`).
- `strip X` then `add X` gives the files and slot lines back byte for byte (tested in [`scripts/modules.test.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/modules.test.mjs) for `ai`, `support`, `oauth`, `push`, `pwa`, `sentry`, `themes` and all together).
- The entries of a module's files in [`eslint-suppressions.json`](https://github.com/Blazheiko/vibe-template/blob/main/eslint-suppressions.json) (the `no-unsafe-type-assertion` ratchet) go with the files: `strip` drops them, `add` takes them back from the template, so a project without the module names no missing file there and one that adds it back still lints.
- A module is in a tree when its first file is there.

The plan / undo mechanism and the migration drift check are shared with [`pnpm gen:resource`](/en/backend/gen-resource): [`scripts/change-plan.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/change-plan.mjs).

`strip` / `add` touch only files, slot lines and edits. [`make new-project`](/en/guide/new-project) applies the rest when it strips a module from a new project: its migrations (the chain is joined over them), its manifest, `packages`, `env`, and `POSTGRES_IMAGE` by `infrastructure`. What `inBase` names stays in the base files, and the project still works without the module.

In a generated project, [`pnpm template:add`](/en/guide/template-add) adds modules with the rest too: the module from the template version of `.template.json`, the drift check, a new migration per module at the end of the chain (its own SQL first), `packages`, `env`, `POSTGRES_IMAGE` and `.template.json`, in one plan, all or none.
