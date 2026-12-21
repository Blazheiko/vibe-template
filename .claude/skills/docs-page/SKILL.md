---
name: docs-page
description: >
    Writes or updates the bilingual public documentation (VitePress, documentation/ in Ukrainian and
    documentation/en/ in English) so that pnpm docs:verify passes. Use it when the user asks to add,
    write or update a documentation page, to document something (a variable, a route, a command or
    a behaviour, even without the word page), and whenever a change touches
    public backend behaviour (a route, an env variable, a middleware, a migration, the DB schema),
    whose page changes in the same PR.
---

# Documentation page

Sources of truth: the Documentation section of `AGENTS.md`; "Readable for a beginner" in
`documentation/en/guide/workflow.md`; the checks in
`documentation/scripts/verify-dist.mjs` (`TWINS = 'error'`: every page has its twin in the other
locale) and `documentation/scripts/verify/content.mjs` ("Checking the content" in the workflow
page); the sidebar groups in `documentation/.vitepress/config.ts` (`sidebarGroups`). If they and
this skill disagree, they win: tell the user the skill is stale.

## Step 0: Process

A question about the docs only reads. A page written for a change belongs to that change's feature
and PR (`docs/agents/workflow.md`); a page on its own is a `feat-XXX` of its own.

## Which page

Most work is an update of a page that exists. Find it from the change, both locales:

| The change                    | The page (UA; EN under `documentation/en/`)                            |
| ----------------------------- | ---------------------------------------------------------------------- |
| an env variable               | `documentation/backend/configuration.md`                               |
| a migration, the DB schema    | `documentation/backend/database.md` and the domain page                |
| a middleware                  | `documentation/backend/middlewares.md`                                 |
| a scheduler job, a queue job  | `documentation/backend/scheduler.md`, `documentation/backend/queue.md` |
| a route, a domain's behaviour | the domain's page in `documentation/backend/` (`grep -rl` the route)   |
| a frontend screen or pattern  | `documentation/frontend/`                                              |

A module's pages are listed in `docs` of its `modules/<name>/module.json`.

## Steps

Each step is done when its check holds.

1. **Twins.** A new page is two files, `documentation/<path>.md` (Ukrainian) and
   `documentation/en/<path>.md` (English), with the same path; an update changes both. Links inside
   `en/` start with `/en/`. Done: every changed page has its twin changed in the same diff.
2. **Frontmatter** of a new page: `sidebar: { group, order, label? }`, the same `group` and `order`
   in both locales; `group` is an `id` of `sidebarGroups` (`first-day`, `guide`, `backend`,
   `integrations`, `tutorials`, `packages`, `reference`), and its `roots` must hold the page's
   folder. Model: the head of `documentation/en/backend/queue.md`. Done: the page shows in the
   sidebar of both locales.
3. **Content from the code.** One `#` heading, then text written from the code, with GitHub links
   (`https://github.com/Blazheiko/vibe-template/blob/main/<path>`) to the files it describes. What
   the code does not do yet goes under `::: warning План` (UA) / `::: warning Plan` (EN). Secrets
   only as placeholders. Done: every claim points at a file that exists, and the content check
   (step 6) finds every `make` target, `pnpm` script, repository path (backticked, or in a code
   block: an import, a first-line comment, a shell word) and GitHub link of the page. Code
   copied from a file that `@include` cannot show sits under `<!-- snippet: <path> -->` above
   its fence (one file, its lines in order, `// …` for a gap, no comments written for the
   page). A file the reader creates in a tutorial is written with a placeholder or added to
   `TUTORIAL_PATHS` in `documentation/scripts/verify/content.mjs` with its reason.
4. **Readable for a beginner** (the rules in `documentation/en/guide/workflow.md`; all of them for
   a `first-day` page, 1, 2 and 6 for the opening of any other page):
    1. a term is explained on first use in a short clause, linked to `/reference/glossary`
       (`/en/reference/glossary` in `en/`); a term the glossary lacks is named in the PR;
    2. the page opens with what it solves and when it is needed; internals come later;
    3. every command is followed by what the reader should see, checked against the code that
       prints it, and a typical failure gets an "if not" row;
    4. samples of real code are includes (step 5), tutorial code uses only imports that exist;
    5. what the base profile lacks sits under `::: info Модуль` / `::: info Module`;
    6. no feature numbers or history ("used to", "not fixed in your version");
    7. one idea per paragraph, lists over long comma runs.

    Done: each rule holds on the changed pages.

5. **Includes.** Real code is shown with `<!--@include: …#name-->` and `// #region name` /
   `// #endregion name` markers in the source. The source is a file of the base profile (a module's
   files are gone in a base project, and the include with them), listed in the `paths` of
   `.github/workflows/docs.yml`; a partial include also has an `INCLUDE_MARKERS` entry in
   `documentation/scripts/verify-dist.mjs` (the heading above the sample, one token of the code).
   Done: `docs:verify` reports no include error, and the content check finds the region markers.
6. **Verify.** `pnpm docs:build && pnpm docs:verify`. `docs:verify` first runs the content check
   (`documentation/scripts/verify-content.mjs`, no build needed), which prints
   `file:line — what is wrong` for a missing target, script, path, include region or link; fix the
   page, or the code it names. Done: both pass; the PR description says so.
