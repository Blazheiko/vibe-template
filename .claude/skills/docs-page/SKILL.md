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

Sources of truth: the Documentation section of `AGENTS.md`; the checks in
`documentation/scripts/verify-dist.mjs` (`TWINS = 'error'`: every page has its twin in the other
locale); the sidebar groups in `documentation/.vitepress/config.ts` (`sidebarGroups`). If they and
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
   only as placeholders. Done: every claim points at a file that exists.
4. **Includes.** A page that uses `<!--@include: …-->` has its source in the `paths` of
   `.github/workflows/docs.yml`. Done: the source path is listed there.
5. **Verify.** `pnpm docs:build && pnpm docs:verify`. Done: both pass; the PR description says so.
