# feat-413 — GitHub template repository

Task list: docs/plan/template-simplification-f4-tasks.md (feat-413).

## State

- Done 2026-12-10 in the repository. `make new-project NAME=<name> PROFILE=base|full ARGS=--in-place` turns a fresh
  copy made by GitHub's "Use this template" (one commit, nothing changed) into the project in that checkout: the
  template commit is found by the copy's root tree among the last 500 commits of the template's default branch
  (`--template-repo`; `--template-commit <sha>` without the network), written to `.template.json`, so `template:add`
  can fetch modules; `project.repository` is the checkout's `origin`. The template checkout itself is refused (its
  history). Docs: `guide/new-project.md` (uk + en), README.
- Not done (external, for the owner): mark the repository as a template; the copy takes `main`, so the release
  `dev` → `main` must carry this first.
- The row and this file were added after the code (the branch started from the feat-412 branch).

## Evidence of Completion

- `make check`: exit 0 — backend 4288, frontend 2060, shared 171, api-playground 129, landing 103,
  documentation 34, scripts 233 (incl. `--in-place`: a copy with one commit → the project, the template commit found
  by its tree in a local template repository, no mention of the template left; the template checkout and a changed
  copy refused).
