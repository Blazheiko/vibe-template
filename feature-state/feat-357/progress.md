# feat-357 progress

Phase Ф0 of `docs/plan/template-simplification-plan.md` without the comment cleanup (feat-358).
Branch `chore/feat-357-history-cleanup` from `origin/dev` @ `3da3819e`, registry #1150.

## Baseline

`./init.sh` on a clean worktree of `origin/dev` @ `3da3819e`: exit 0 (backend 4171, frontend 2017, api-playground 129, landing 103, shared 168, docs 26,
scripts 140 tests passed; build ok).

## History tag

`history-2026-12` (annotated, on `3da3819e`, pushed to origin) keeps the tree as it was before
this feature: the full `feature_list.json` (354 rows), every plan in `docs/plan/`, the dated
reports, `docs/screenshots/`, `docs/presentations/`, `docs/security/`.

## Changes

- **Registry.** `feature_list.json` keeps only open features (604 KB → 4 KB). The 352 `done` and
  2 `cancelled` rows are indexed in `docs/history/features-archive.json` (id, name, status, PR
  numbers from `evidence`); full rows at the tag. `schema.status_values` gains `cancelled`,
  `schema.archive` explains the archive. AGENTS.md (startup step 2, "Closing the feature"),
  `docs/agents/issue-tracker.md` and the Workflow page (both locales): archived features count as
  `done` for `dependencies`, their ids stay reserved, `evidence` stays short.
- **docs/.** Removed from `dev` (kept at the tag): 101 files of `docs/plan/` (all but this
  plan), the five dated reports at the root of `docs/`, `docs/screenshots/`,
  `docs/presentations/`, `docs/security/`. `docs/` 5.5 MB → ~0.3 MB. Kept: `docs/adr/`,
  `docs/agents/`, `docs/requirements/`, `docs/reference/`, `docs/support-knowledge-base/` (the
  image copies it and the KB init reads it), `docs/history/`.
  `docs/requirements/` was not shortened: nothing in it points at removed files, and trimming
  requirements is a content decision outside this feature.
- **Links.** Every link to a removed file in `docs/adr/` and `documentation/` (24 files, both
  locales) points at `blob/history-2026-12/...`. README and "Implemented features" read the
  registry at the tag. Comments in code that name `docs/plan/...` are feat-358.
- **Config.** `.dockerignore` and `docs.yml` paths drop the removed directories (no
  `<!--@include-->` used them); `.dockerignore` lists `docs/history`. `.gitignore` drops three
  entries for paths that no longer exist (`docs/tech_spec/…`, `packages/backend/.windsurf/`,
  `packages/backend/openspec/`).
- **init.sh.** The next steps no longer say "Pick ONE unfinished feature"; they point at
  `make services-up` / `make dev`, the "your project" guide, AGENTS.md and `make check`.
- **Language.** Russian comments, console messages and api-playground UI strings translated
  into English: `Dockerfile`; backend `config/app.ts`, `vendor/utils/validation/get-typed-payload.ts`;
  frontend `App.vue`, `router/index.ts`, `service-worker.ts`, `stores/push.ts` (comments, console
  and `Error` messages), `styles.css`, `views/Login.vue`, `vite.sw.config.ts`,
  `composables/README.md` (whole document); api-playground navigation components (UI text:
  "Route groups", "Expand", "Collapse", "No routes found"…), `utils/base-api.ts`,
  `views/RouteDetailView.vue`. Comments that only restated the next line were deleted, as were
  three `<style scoped>` blocks holding only a placeholder comment. Left as is: language names in
  `shared/src/enums/languages.ts`, the local `.cursor/` rules and `docs/` of api-playground.

## Evidence of Completion

- `make check` (on the branch, 2026-12-07): exit 0. Tests passed: backend 4171, frontend 2017,
  api-playground 129, landing 103, shared 168, documentation 26, scripts 140 (same counts as the
  baseline; no test changed).
- `pnpm docs:build && pnpm docs:verify`: exit 0, `verify-dist: all checks passed`.
- Translation agent's narrow runs: api-playground 129 passed, frontend `src/stores` +
  `src/__tests__` 580 passed, eslint on the 14 changed TS/Vue files clean.
- PG / Redis / e2e suites: not run, no backend DB, Redis or UI behaviour changed (comments,
  console text of `stores/push.ts` and api-playground labels only; no spec asserts them).
- Sizes: `feature_list.json` 4 KB (was 604 KB), `docs/` ~0.3 MB (was 5.5 MB).

## Golden path

- `git show history-2026-12:feature_list.json | jq '.features | length'` → 354;
  `git show history-2026-12:docs/plan/passkeys-mfa-plan.md` opens the plan a link points at.
- `./init.sh` prints the new next steps.

## Current state

Done; ready for review.

## Notes for Next Session

feat-358 (comment markers) starts after this feature is `done`.
