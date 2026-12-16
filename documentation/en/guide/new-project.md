---
sidebar:
    group: first-day
    order: 80
    label: '8. A new project: make new-project'
---

# A new project: `make new-project`

`make new-project` makes your own project out of the template: a copy in a directory of its own, with the modules of the chosen profile, the template renamed to your project, an empty feature registry and new secrets. The template checkout is only read: `git status` in it stays clean after a run and after a second one. Code: [`scripts/new-project.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/new-project.mjs).

```bash
make new-project NAME=acme PROFILE=base
make new-project NAME=acme PROFILE=full DIR=../acme-full ARGS="--repo acme-inc/acme --git"
```

pnpm equivalent: `pnpm new-project --name acme --profile base` (the same options as below).

| Option            | What it does                                                                                                                             |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `NAME`            | the project name, kebab-case, up to 40 characters (`acme`, `acme-shop`)                                                                  |
| `PROFILE`         | `base` or `full` ([profiles](/en/backend/modules#profiles))                                                                              |
| `DIR`             | where to create it; by default `../<NAME>`, next to the template checkout. It must be absent or empty, and outside the checkout          |
| `--repo <o/name>` | (in `ARGS`) the GitHub repository of the project, for the links in the documentation and the configuration; by default `your-org/<NAME>` |
| `--git`           | (in `ARGS`) gives the project a Git history of its own: `git init` and one commit of the whole tree                                      |
| `--no-lockfile`   | (in `ARGS`) skips `pnpm install --lockfile-only` (then run `pnpm install` in the project before the first commit)                        |

## What it does

1. **Copies a commit, not the working tree.** The project is `git archive HEAD` of the checkout: changes not committed are not in it (the command says so when the tree is dirty). So the commit in `.template.json` is exactly what the project was made from.
2. **Applies the profile.** `modules/profiles.json` says which modules the profile has; every other module is stripped ([Module manifests](/en/backend/modules)): its files, its lines in the slots and its edits of base text, its migrations, its manifest, its package dependencies and scripts, its variables in `.env.optional.example`. `base` has no module, `full` has every module of the template (`ai`, `support`, `oauth`, `pwa`, `push`, `sentry`, `themes`).
3. **Keeps the migration chain consistent.** A module's migration folder goes, and the snapshot that followed it takes its `prevIds`: the snapshots hold diffs, so the chain without the module is the chain of the rest. The tables of a module live in its own schema file (`packages/backend/src/database/modules/<name>.ts`, read by drizzle-kit next to `schema.ts`), so the migration drift check of the project (`make check`) stays clean. The base migrations of the template are squashed into one (`20261017193054_init`, feat-412, [Database](/en/backend/database)), so a new `base` project has two migrations (`…_init` and the base `…_queue_jobs`, the `jobs` table of the job queue) and `full` six: those two and one each for the modules `ai`, `support`, `oauth`, `push` (`pwa`, `sentry`, `themes` have no tables).
4. **Sets `POSTGRES_IMAGE`** in `packages/backend/.env.example` by the modules left: `pgvector/pgvector:1.0.0-pg16-trixie` when one needs pgvector (`support`), `postgres:16` otherwise. In `base` the database has no `vector` extension at all.
5. **The landing** names pgvector only with `support` (the edit of the `support` manifest in `packages/landing/src/content/{en,uk,pl}.ts`).
6. **Renames the template** to the project (the rule below) and formats the renamed files with the template's Prettier.
7. **Empties the registry** (`feature_list.json`, `docs/history/features-archive.json`) and takes out the tools of the template itself: `scripts/new-project.mjs` and its test, `scripts/modules.test.mjs`, `scripts/template-add.test.mjs`, `modules/profiles.json`, the `new-project` target and script, the nightly run of the profiles (`.github/workflows/profiles.yml` and its scripts in `.github/scripts/`).
8. **Writes `.template.json`** and `packages/backend/.env` (the same as `make env`: a new `APP_KEY`, `MFA_ENCRYPTION_KEYS`, the queue keys `QUEUE_PAYLOAD_KEYS` and `QUEUE_DEDUPE_KEY`, demo accounts printed once; plus `APP_NAME=<NAME>` and `REDIS_PREFIX=<NAME>:`).
9. **Updates `pnpm-lock.yaml`** to the packages of the profile (`pnpm install --lockfile-only --prefer-offline`).
10. With `--git`, commits the whole tree (`.env` stays out: it is in `.gitignore`).

## `.template.json`

```json
{
    "template": {
        "repository": "https://github.com/Blazheiko/vibe-template",
        "commit": "<sha of the template>",
        "tree": "<sha of the tree of the copy>",
        "tag": null
    },
    "project": {
        "name": "acme",
        "repository": "your-org/acme"
    },
    "profile": "base",
    "modules": [],
    "postgres": "compose"
}
```

`template.tree` is the tree of the copy the project was made from (`HEAD^{tree}`): `template:add` takes modules only from a `template.commit` with that tree. After the project is made, this file is the one source of what the project holds: the profile file is not copied into it. `postgres` says where the database lives: `compose` (the default, PostgreSQL of `docker-compose.yml` with `POSTGRES_IMAGE`) or `external` (a managed database you set by hand). `project` is the name and the repository the template was renamed to: [`pnpm template:add`](/en/guide/template-add) renames the module files it brings by the same rule.

## The rename rule

What names the template, and what it becomes (in this order, every text file of the project):

| In the template                                                                    | In the project (`NAME=acme-shop`, `--repo acme/shop`) |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `https://github.com/Blazheiko/vibe-template`                                       | `https://github.com/acme/shop`                        |
| `https://blazheiko.github.io/vibe-template`                                        | `https://acme.github.io/shop` (the documentation)     |
| `/vibe-template/` (the VitePress base path)                                        | `/shop/`                                              |
| `vibe-template` (packages, compose project, images, bucket, `*.example` addresses) | `acme-shop`                                           |
| `vibe_template` (the database name)                                                | `acme_shop`                                           |
| `Vibe Template` (the product name)                                                 | `Acme Shop`                                           |
| `shortName: 'Vibe'` (the PWA name)                                                 | the product name, up to 12 characters                 |
| `APP_NAME=uwebsockets-api`                                                         | `APP_NAME=acme-shop`                                  |

Exceptions, kept on purpose:

- `LICENSE`: the copyright notice of the template (the MIT license asks to keep it);
- `documentation/reference/author.md` and its English twin: who made the template (attribution);
- `docs/`: the internal history of the template (plans, ADRs), with historical links;
- `.template.json`: where the project came from;
- `scripts/template-project.mjs`: the rule itself, which `template:add` applies in the project.

The check: `node scripts/new-project.mjs check-names --root <dir>` (the template keeps it; run it from the template checkout) lists every line under the directory that still names the template or its addresses, built output included (`dist/` of the packages, `documentation/.vitepress/dist`), the exceptions and the built author pages left out. The local search index of the documentation is left out too: it repeats the text of every page, the author pages included.

## The Git history

Without `--git` the project has no `.git`: create the repository yourself. With `--git` it gets one commit, `Create <NAME> from <template> at <sha> (<profile>)`, on `main`, and `git status` is clean right after. The template's own history is not carried over: the project starts from that commit, and `.template.json` names the template version.

## From GitHub's "Use this template"

The template repository can be a GitHub template repository: **Use this template** makes a new repository whose one commit holds the template's tree (the default branch, `main`: the last release). That copy is still the template; turn it into the project in that checkout:

```bash
git clone https://github.com/<you>/<repo>.git && cd <repo>
pnpm install
make new-project NAME=<name> PROFILE=base ARGS=--in-place
pnpm install
git add --all && git commit -m "Make <name> from the template"
```

`--in-place` takes only a fresh copy: a Git checkout with one commit and nothing changed (the template checkout itself, with its history, is refused, and so is a shallow clone made with `git clone --depth`, whose cut history also shows one commit: clone without `--depth`). It finds the template commit the copy was made from by its tree in the template repository (`--template-repo <url|path>`, by default `https://github.com/Blazheiko/vibe-template`; it fetches the last 500 commits of its default branch into a temporary repository, so the checkout's history and objects are not touched) and writes it into `.template.json`, so [`pnpm template:add`](/en/guide/template-add) can fetch the modules later. Without the network, or for a copy of an older commit, pass `--template-commit <sha>`: the full 40-character SHA (`git rev-parse <commit>` in a template checkout), the only form `template:add` accepts; a short one is refused before any change. The project's repository (`project.repository`, the rename rule) is the checkout's `origin` unless `--repo` names another. Then everything goes as above, in a temporary directory, and the result replaces the tracked files of the checkout, all or none: a failure half-way puts every file back ([`scripts/change-plan.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/change-plan.mjs)). Local files Git does not track stay: ignored ones such as `node_modules`, an existing `packages/backend/.env` (kept, no new secrets are written; it is made to match the project: `POSTGRES_IMAGE` becomes the profile's, a value still equal to the template's default in `.env.example` such as `PGSQL_DB_NAME` takes the project's, a missing `APP_NAME` / `REDIS_PREFIX` is added; secrets and values set by hand stay, and the command prints the names it changed), and `.git`. When such a file or folder is in the way of a file of the project, or a path the project changes is not writable, the command lists it and stops before any change. The template commit and the copy must agree: `.template.json` records the copy's tree, and `template:add` refuses a `template.commit` of another tree. Nothing is committed. Run `pnpm install` before the commit: the lockfile follows the profile. Tested in [`scripts/new-project.test.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/new-project.test.mjs).

## After creating

```bash
cd ../acme
make setup                 # tools, dependencies, shared (.env is already there)
make services-up           # PostgreSQL (POSTGRES_IMAGE), Redis, S3, Mailpit
make db-create db-migrate
make db-seed ARGS=--demo   # the demo admin signs in with a TOTP from the seed
make dev
```

These are the steps the generator prints at the end. `make first-run` runs all of them except `make dev` in one go: `make setup`, `make services-up`, `make db-create`, `make db-migrate` and `make db-seed ARGS=--demo`. The [quick start](/en/guide/getting-started) uses it. Without Make, see [Run with pnpm](/en/guide/pnpm).

A module left out by the profile can be added later: [`pnpm template:add`](/en/guide/template-add). Then [Your project on the template](/en/guide/your-project): the texts, the icons, your own domain.

::: info Note: AI in a `base` project

The AI disclosure banner (`AiDisclosureBanner` in `App.vue`) and the [`/ai-policy`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/views/AiPolicy.vue) page stay in a `base` project on purpose: they describe a **potential capability**, the AI features the project gets once it adds the modules with [`pnpm template:add ai support`](/en/guide/template-add). While the `ai` and `support` modules are absent, the app calls no AI, and the texts of the banner and the page speak of features that are not there yet. If the project plans no AI, remove the banner and the page or change their texts before publishing ([legal pages](/en/guide/your-project)).
:::

::: warning Plan

- Some of a stripped module stays in base files, by design of this first slice (the manifest names it under `inBase`): the shared contracts, permissions and audit actions, the locale texts, the module's documentation pages.

:::
