---
sidebar:
    group: guide
    order: 20
---

# Workflow

This section describes how work by humans and agents is organized in the repository: how to pick a feature, where its state is stored, when it counts as complete and what to update in the documentation. The rules are taken from [`AGENTS.md`](https://github.com/Blazheiko/vibe-template/blob/main/AGENTS.md) and [`docs/agents/`](https://github.com/Blazheiko/vibe-template/tree/main/docs/agents).

::: info Looking for how to turn the template into your own product?
This page describes the workflow in the template repository. How to rename the template, change the interface and choose integrations for your own project is described in the [Your project on the template](/en/guide/your-project) section.
:::

## Two modes

By default the repository works in **solo mode**: one owner takes one feature at a time, and one PR carries the whole feature: its row in `feature_list.json`, its code and its evidence. The rules for agents are in [`docs/agents/workflow.md`](https://github.com/Blazheiko/vibe-template/blob/main/docs/agents/workflow.md). When several owners work in parallel, the repository switches to **team mode** ([`docs/agents/team-mode.md`](https://github.com/Blazheiko/vibe-template/blob/main/docs/agents/team-mode.md)): every status change becomes a separate PR to `dev`, feature branches do not touch the registry, and a separate "Mark feat-XXX done" PR closes a feature. The mode is stated at the top of `AGENTS.md`.

## Session start

This applies to **implementation** sessions. Analysis, code review and questions only read: they pick no feature, change no status and make no commits. A `not-started` feature is never started on your own initiative.

1. Check the working tree: `git branch --show-current` and `git status`. Do not discard, stash or overwrite changes that are not yours; if the tree is dirty with someone else's work, or you must switch branches, use a separate `git worktree`.
2. Read [`feature_list.json`](https://github.com/Blazheiko/vibe-template/blob/main/feature_list.json) from `origin/dev` (`git fetch`, then `git show origin/dev:feature_list.json`) and the open PRs (`gh pr list --base dev`): in solo mode a feature in progress has its row only on its branch until the merge. Find the feature that matches the request and whose `owner` is you:
    - an open PR or branch with your feature: continue it there;
    - `not-started`: start it only when the request asks for it and its `dependencies` are `done`;
    - `blocked`: read the blocker in `progress.md` on the branch and report it, resume once it is resolved;
    - no matching feature: do not expand scope; work the request asks for becomes a new feature (the next free id).
3. Start a feature: a branch from `origin/dev` (the name from `branch`), whose first commit sets the row to `in_progress` (or adds it) and creates `feature-state/<feat-id>/progress.md`.
4. When resuming, read `progress.md` (state, blockers, "Notes for Next Session") and `session-handoff.md`, if present.
5. Run [`./init.sh`](https://github.com/Blazheiko/vibe-template/blob/main/init.sh). It is a wrapper around `make init`: `pnpm install`, building `shared`, `make check` (`verify-makefile`, `verify-compose`, `verify-modules`, `verify-skills`, `format:check`, `typecheck`, `lint`, `check-bundle-graph`, `check-cold-start`, `check-i18n`, `check-migration-drift`, `test`, the same steps as the CI `quality` job on the release PR to `main`) and `pnpm build`. It stops at the first error. If it fails, record the failure (command and output) in `progress.md`; then either fix it, when fixing the baseline is the request, or stop and report. Do not build features on a red baseline. The remaining commands: [make commands](/en/reference/make).
6. Each owner works on one feature at a time. New work is a new feature, not an expansion of the current one.

## `feature_list.json`

The file lists the features that are planned or in progress; `dev` holds the merged state. Its `schema` block defines the fields and allowed statuses:

| Field          | Meaning                                                                |
| -------------- | ---------------------------------------------------------------------- |
| `id`           | Identifier of the form `feat-XXX`                                      |
| `name`         | Feature name                                                           |
| `description`  | Description, often with a link to the plan in `docs/plan/`             |
| `owner`        | The human or agent responsible for the feature (exactly one)           |
| `branch`       | The branch where `feature-state/<feat-id>/` lives                      |
| `dependencies` | List of `id`s that must be `done` before starting                      |
| `status`       | `not-started`, `in_progress`, `blocked`, `review`, `done`, `cancelled` |
| `evidence`     | The PR and one line of check results that confirm completion           |

A feature's row is edited only by its owner. A plan in `docs/plan/` may register several features at once (`not-started`) via a PR to `dev`. A feature that will not be built gets `cancelled` with the reason as its `evidence` and goes to the archive, never deleted.

The registry holds only open features. A finished or cancelled one leaves it in the last commit of its PR: the row moves to [`docs/history/features-archive.json`](https://github.com/Blazheiko/vibe-template/blob/main/docs/history/features-archive.json) as id, name, status, PRs and one line of evidence; the full evidence stays in the PR. The archive also indexes the features finished before 2026-12-07, whose full rows are in [`feature_list.json` at the tag `history-2026-12`](https://github.com/Blazheiko/vibe-template/blob/history-2026-12/feature_list.json). Only an archived entry with `status: "done"` satisfies `dependencies` (a `cancelled` one never does), and every archived id stays reserved: a new id is the next after the highest in both files and in open PRs.

## Statuses

In solo mode a status changes by a commit on the feature branch; in team mode, by a separate PR to `dev`. `blocked` is allowed: the reason is recorded in `progress.md` on the branch, and the PR stays open as a draft.

```mermaid
stateDiagram-v2
    [*] --> not_started
    not_started --> in_progress
    in_progress --> review
    in_progress --> done
    review --> done
    review --> in_progress
    in_progress --> blocked
    blocked --> in_progress
    done --> [*]
```

In the diagram, `not_started` means `not-started` (Mermaid does not allow a hyphen in a state identifier). `review` is used when someone reviews the PR before the merge; in solo mode without a reviewer a feature goes from `in_progress` straight to `done` in its last commit.

Dependencies are mandatory: a feature cannot be started until its `dependencies` are `done`. If you need to start earlier, split the dependency into a separate, smaller `feat-XXX` and close it first.

## Definition of Done

A feature is complete when `feature-state/<feat-id>/progress.md` records, under **Evidence of Completion** (and the PR description repeats it):

- `make check` is clean (build of `shared`, Makefile, compose, module and skill checks, `format:check`, `typecheck`, `lint`, bundle graph, cold start, `check-i18n`, migration drift, `test`);
- the checks by scope of the change: `pnpm --filter frontend test:e2e` for UI, `make test-e2e-landing` for the landing, `make test-pg` / `make test-redis` for backend DB or Redis code, `pnpm docs:build && pnpm docs:verify` for documentation;
- for PG and Redis, the local test output with the executed and skipped counts (CI does not run on PRs to `dev`): the suites skip without `PG_TEST_URL` / `REDIS_TEST_URL`, so a running service or a green `pnpm test` proves nothing;
- the manual verification of the golden path is described.

**Closing the feature (solo mode).** The last commit of the branch moves the row from `feature_list.json` to the archive with `status: "done"` and short `evidence` (the PR, one line of check results) and deletes `feature-state/<feat-id>/`; then the PR is merged into `dev` with a merge commit. If someone reviews the PR, they do it before that commit. In team mode a separate "Mark feat-XXX done" PR does the same after the merge.

Commands are described in the [Scripts](/en/reference/scripts) section, tests in the [Testing](/en/backend/testing) section.

## End of session

This applies only to implementation sessions and only to your own changes within the active feature. Commit and push the feature branch with an updated `progress.md` (current state, modified files, next step). If the work is unfinished, fill in `session-handoff.md` so the next session starts without losses. Analysis and review sessions make no commits. If push is unavailable, keep the commit locally and report why.

## Branches, commits, PRs

- `dev` is the integration branch. Feature branches start from `origin/dev`; their PRs (and, in team mode, the registry PRs) target `dev` (`gh pr create --base dev`) and are merged with a merge commit.
- GitHub Actions do not run on PRs to `dev`: the workflows' `pull_request` triggers are limited to `main`. A PR to `dev` is merged on the local evidence alone.
- `main` only receives releases: a PR `dev` → `main` runs the full CI (`quality` and `e2e` are required; `pg-tests`, `redis-tests`, `e2e-extra`, `docker-images` and `docs` run by path) and is merged with a merge commit when every check is green. A failure is fixed by a branch into `dev`, not by a commit on `main`. After the release, `dev` is brought level with `main` (`git merge --ff-only origin/main`).
- A PR merged into `main` directly (Dependabot updates) is merged back into `dev` right after.
- The feature branch is given in `branch`, usually with the feature id: `chore/feat-360-dev-commands`, `feat/…`, `fix/…`.
- Commits are written concisely, intent first. Useful trailers: `Tested: pnpm test` or `Not-tested: requires production credentials`.
- A PR describes the change, the verification performed and related issues, and for visible frontend changes adds screenshots or a screen recording.

## Documentation

The site in `documentation/` is published to GitHub Pages from `main` via [`.github/workflows/docs.yml`](https://github.com/Blazheiko/vibe-template/blob/main/.github/workflows/docs.yml).

- If public backend behaviour changes (a route, an environment variable, a middleware, a migration or the DB schema), the matching page in `documentation/backend/` is updated in the same PR. For example: [Routing](/en/backend/routing), [Configuration](/en/backend/configuration), [Database](/en/backend/database).
- Pages are written from the code, with links to sources on GitHub. Things that are not implemented yet are marked with `::: warning Plan`. Use placeholders for secrets.
- The site is bilingual: the Ukrainian page `documentation/<path>.md` and the English `documentation/en/<path>.md` change in one PR. A new page is one file per locale: its frontmatter places it in the sidebar (`sidebar:` with `group`, `order` and an optional `label`, else the page's heading is used; the groups are in [`documentation/.vitepress/config.ts`](https://github.com/Blazheiko/vibe-template/blob/main/documentation/.vitepress/config.ts), the builder in [`sidebar.ts`](https://github.com/Blazheiko/vibe-template/blob/main/documentation/.vitepress/sidebar.ts)). [`docs:verify`](https://github.com/Blazheiko/vibe-template/blob/main/documentation/scripts/verify-dist.mjs) checks every article without a list of pages: it is built, starts with the heading of its source, has enough text, has a `sidebar` entry (or `sidebar: false`) and a twin in the other locale. The twin rule is the `TWINS` setting: `error` in the template; an app can set `warn`, or `off` for a site in one language.
- If a page uses `<!--@include-->`, the source path must be in `paths` in `docs.yml`.
- Before merging, run `pnpm docs:build && pnpm docs:verify`.

### Checking the content

`pnpm docs:verify` first runs [`verify-content.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/documentation/scripts/verify-content.mjs) (the rules are in [`verify/content.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/documentation/scripts/verify/content.mjs)). It reads the Markdown sources of both locales without a build and fails with a `file:line — what is wrong` line when a page names something the repository does not have:

- a `make <target>` (in backticks or in a shell block) that the root `Makefile` does not define;
- a `pnpm <script>`, `pnpm run <script>`, `pnpm --filter <package> <script>` that the right `package.json` does not have. pnpm's own commands (`install`, `exec`, `dlx`…) are not scripts. A bare `pnpm <script>` that the root does not have passes when a workspace package has it: the pages also show commands run in a package folder (the container's working directory is `packages/backend`);
- a path in backticks with a `/` and the extension `.ts`, `.mjs`, `.js`, `.json`, `.yml`, `.yaml`, `.sh`, `.vue`, `.md` or `.sql`. It is looked up from the root, from the package roots (`packages/backend/src/`, `packages/frontend/src/`, `packages/shared/src/`…), through the aliases (`#app/`, `@/`) and as the end of a repository path (`features/auth/routes.ts`);
- the same kind of path inside a code block: in a comment on the first line of the block (`// app/features/auth/routes.ts`), in its title (` ```ts [file.ts] `), in a word of a shell block, and an import (`from '#app/…'`, `import('…')`). An import specifier ending in `.js` matches its `.ts` source or its `.d.ts` declarations;
- an import of a workspace package subpath (`shared/schemas`, `shared/features/<name>/contract`) that is not a key of the package's `exports` (wildcard keys included), or whose file of the `shared-source` condition (else `import`) does not exist. npm packages (`vue`, `@vue/shared`) and relative imports (`./x.ts`) are not checked;
- an `<!--@include-->` directive whose file does not exist or, with a `#region` suffix, does not hold the `#region` / `#endregion` markers of that region (without them VitePress silently includes the whole file);
- a code block under a `<!-- snippet: <path> -->` marker (see rule 4 below) holding a line that the file at `<path>` (from the repository root) does not have, or not in this order; a marker that names no file or stands above no block;
- a GitHub link `…/blob/main/<path>` or `…/tree/main/<path>` to a path that does not exist.

Not checked: placeholders (`<name>`, `…`, `*`, `{id}`, `NAME`, `XXX`), build output (`dist/`), the content of `::: warning Plan` blocks and the files a tutorial page has the reader create: they are listed in `TUTORIAL_PATHS` with a reason each. A page with a known temporary mismatch goes into `SKIPPED_PAGES` with its reason and leaves it with the fix. Tests for every kind of failure: [`content.test.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/documentation/scripts/verify/content.test.mjs) (`pnpm --filter documentation test`, part of `make check`).

### Readable for a beginner

Rules for the pages of the "First day" path (`group: first-day`) and for the opening paragraphs of the other pages:

1. **A term is explained on first use** in a short clause, with a link to the [glossary](/en/reference/glossary): "throttling (a limit on the number of attempts)".
2. **Why first, then how.** A page opens with 2–3 sentences: what task it solves and when you will need it. Internal details (Redis keys, the middleware order) come below, under a heading of their own.
3. **Every step can be checked.** After a command comes what you should see (a log line, a `curl` answer, a page), and a typical failure is a row of an "if not" table. A log line or an output is checked against the code that prints it.
4. **Samples compile as they are.** Real code is included with the `<!--@include-->` directive with a `#<name>` suffix and `// #region <name>` / `// #endregion <name>` markers in the source, not copied. The source must be in the base profile (module files are gone in a `base` project) and in the `paths` of `docs.yml`; a partial include needs an entry in `INCLUDE_MARKERS` in `verify-dist.mjs` (the heading above the sample and one token of the code). Code that cannot be included (a module file, a few lines from several places of a file) is copied under a `<!-- snippet: <path> -->` marker above the fence: one file per marker, every line as in the file (indentation aside), in its order, `// …` where lines are left out, a `…` inside a line for any text. A comment written for the page fails the check, so the explanation goes in the text around the block, and a block showing two files is two blocks. Tutorial code that is not in the repository stays text without a marker, but every import and call in it exists.
5. **Modularity is visible at once.** What the `base` profile lacks is marked with a `::: info Module` block; introductory pages do not promise module features as base ones.
6. **No development history.** Feature numbers, "it used to be", "the fix is not in your version yet" stay out of public pages.
7. **Short paragraphs, direct sentences.** One paragraph, one idea; lists instead of long comma-separated enumerations.

## Backlog of upcoming features

There is no separate backlog file. A code issue found during the work (writing documentation included) becomes a new feature: a `not-started` row in `feature_list.json` through a PR to `dev`, and larger work a plan in [`docs/plan/`](https://github.com/Blazheiko/vibe-template/tree/main/docs/plan) whose steps are registered as features. How the registry is kept: [`docs/agents/issue-tracker.md`](https://github.com/Blazheiko/vibe-template/blob/main/docs/agents/issue-tracker.md).
