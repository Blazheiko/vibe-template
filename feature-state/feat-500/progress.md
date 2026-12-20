# feat-500 — docs content check in docs:verify

Plan: `docs/plan/documentation-accuracy-plan.md`, section "feat-500".

## Goal

`pnpm docs:verify` fails with `file:line — what is wrong` when a page of `documentation/` (both
locales) names a `make` target, a `pnpm` script, a repository path or an `@include` region that
does not exist, or links to a GitHub path of the template that does not exist.

## Plan

1. A module `documentation/scripts/verify/content.mjs` (Node built-ins only), sharing the command
   parsing of `scripts/verify-skills.mjs` and the link parsing of `code-links.mjs`.
2. A CLI `documentation/scripts/verify-content.mjs` chained in `docs:verify`.
3. Fixture tests for every failure kind (documentation package tests, run by `make check`).
4. Fix the broken references it finds (not on the pages owned by feat-497).
5. Describe the check in `documentation/guide/workflow.md` (both locales) and the `docs-page` skill.

## Notes

- Dependency feat-497 (backend core pages) is still in progress in another branch: the check is
  built against the current `origin/dev`; the coordinator merges `dev` and reruns it after
  feat-497 lands.
