# feat-400: module manifests, profiles, strip/add mechanism

## State

In progress.

## Scope

The "feat-400" section of `docs/plan/template-simplification-f4-tasks.md`: a shared plan /
drift-check / apply-with-undo mechanism extracted from `scripts/gen-resource.mjs`; the manifest
format; the `ai` and `support` manifests (`support.requires = ["ai"]`); `modules/profiles`
(`base`, `full`), read only by `new-project`; tree operations for removing and adding a module
with `requires` checks; a manifest check in `make check`.
