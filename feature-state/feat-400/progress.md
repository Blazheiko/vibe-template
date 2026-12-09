# feat-400: module manifests, profiles, strip/add mechanism

## State

Review. Every checklist item of the "feat-400" section of
`docs/plan/template-simplification-f4-tasks.md` is done (ticked there).

## Scope

The "feat-400" section of `docs/plan/template-simplification-f4-tasks.md`: a shared plan /
drift-check / apply-with-undo mechanism extracted from `scripts/gen-resource.mjs`; the manifest
format; the `ai` and `support` manifests (`support.requires = ["ai"]`); `modules/profiles`
(`base`, `full`), read only by `new-project`; tree operations for removing and adding a module
with `requires` checks; a manifest check in `make check`.

## What changed

- `scripts/change-plan.mjs` (new): the journal (`createJournal`: write / remove / track /
  removeEmptyFolders / undo, first state of each path kept), `applyPlan` (writes, deletions,
  pruning of empty parents; one step each; `faultAt` for tests; all or none),
  `undoAndThrow` (`<label> failed and was undone: …`, or an AggregateError naming the manual
  recovery `git status` / `git checkout` / `git clean`), and the drift check (`drizzleKitOf`,
  `generateIntoCopy`, `runFailure`, `driftOf`). Tests: `scripts/change-plan.test.mjs` (7).
- `scripts/gen-resource.mjs` moved onto it: `generate` writes through a journal and rethrows the
  original error after undo; `remove` uses `applyPlan` with the same step order (3 writes, 5
  deletions, pruning); `checkNoDrift` uses `driftOf`. Messages unchanged; its 28 tests pass
  unchanged.
- Manifest format `modules/<name>/module.json`: `name`, `description`, `requires`, `files`,
  `slots` (`{ file, slot, lines, after? }`, `slot: "imports"` = `// @module-imports`), `env`,
  `packages` (dependencies, scripts), `migrations`, `sql`, `infrastructure`, `docs`, `inBase`
  (module content still in base files). Manifests `modules/ai/module.json`,
  `modules/support/module.json` (from the feat-398 inventory, checked against the tree);
  `modules/profiles.json`: `base: []`, `full: ["ai", "support"]`.
- `scripts/modules.mjs` (new): `check` (`make verify-modules` / `pnpm modules:check`, in
  `check-static`), `planStrip` / `strip`, `planAdd` / `add` (files + slot lines; `requires` both
  ways; anchors, taken files and lines already present checked before writing; `after` keeps the
  slot order independent of the order modules come back in). Tests: `scripts/modules.test.mjs`
  (13), on a temporary copy of every path the manifests name.
- Open point from feat-398 resolved: the prompt seed moved from `ai` to `support`
  (`app/modules/support/seed.ts`, `seed-prompts.ts`, `seed.spec.ts`, `seed.pg.test.ts`; slot line
  `supportModuleSeed`): the prompts are the support chat prompts (texts from `config/support.ts`).
  The known boundary exception `app/modules/ai/seed-prompts.ts -> config/support.ts` is gone
  (`KNOWN_MODULE_EXCEPTIONS` empty).
- The boundary rules read the manifests: `layering.spec.ts` (files under
  `packages/backend/src/`, `requires`) and `module-boundary.spec.ts` (files under
  `packages/frontend/src/`), tests left out. One source of module files.
- Inventory fixes: `e2e/mock/support.ts` is the shared e2e harness (base), not a support file.
  Decision recorded for `AiDisclosureBanner.vue` / `AiPolicy.vue`: they belong to `support`, but
  moving them needs an `App.vue` slot; listed under `inBase` of `support`, follow-up before the
  `base` acceptance of feat-401.
- Docs (uk + en): new `backend/modules.md` (manifest, profiles, check, strip/add, warning on what
  later features apply); `backend/architecture.md` (modules section, warning updated);
  `backend/database.md` (seed of `support`); `backend/gen-resource.md` (shared mechanism);
  `reference/make.md` (`verify-modules`, `check-static`). Makefile target `verify-modules` with
  `## description`.

## Evidence of Completion

- `./init.sh` on the fresh worktree (baseline): green (backend 288 files / 4272 tests, frontend
  144 / 2039, landing 6 / 103, api-playground 12 / 129).
- `make check`: clean (exit 0). backend 288 files / 4272 tests, frontend 144 / 2039, landing
  6 / 103, api-playground 12 / 129, shared 171, documentation 34, scripts 207 (187 + 20 new);
  `verify-modules: 2 manifests and the profiles match the tree`; migration drift clean; lint 0
  errors (3 pre-existing playwright warnings in e2e specs).
- `make test-pg` (throwaway containers: `PG_TEST_URL` on `pgvector/pgvector:pg16-trixie`
  127.0.0.1:55497, `PG_NO_VECTOR_TEST_URL` on `postgres:16` 127.0.0.1:55496, `REDIS_TEST_URL`
  `redis:7-alpine` 127.0.0.1:56398; removed after): 75 files / 739 tests passed, 0 skipped
  (includes the moved `app/modules/support/seed.pg.test.ts`: 1 test passed).
- `make test-redis` (same Redis): 22 files / 257 tests passed, 0 skipped.
- `pnpm docs:build && pnpm docs:verify`: all checks passed; anchors of the new page checked in
  the built HTML.
- "Готово" criteria, in `scripts/modules.test.mjs` on a temporary copy:
    - `strip X && add X` byte for byte (every file and folder compared): `support` (from full),
      `ai` (from a tree without support), both together (`strip ai support && add support ai`),
      and in the other add order (`ai`, then `support`);
    - `add support` without `ai`: "Refusing to add support; nothing was changed … support
      requires ai", tree unchanged;
    - `strip ai` with `support` present: "Refusing to strip ai; nothing was changed … support
      requires ai", tree unchanged;
    - forced fault before every step of `strip ai support` and at the first / middle / last steps
      of `add ai support`: "… failed and was undone: fault injected", tree unchanged;
    - plus: taken file, missing slot, module already present, slot lines changed by hand, and
      the check's negative controls (overlapping files, missing path, missing slot, env variable,
      dependency, folder without a manifest, profile without its requirement, `full` lacking a
      module).
- Golden path by hand (CLI on an rsync copy of the whole worktree): `strip ai` refused (support
  requires ai); `strip support` then `strip ai` (no `app/modules/`, no module lines in
  `http-routes.ts`); `add support` refused (requires ai); `add ai support` → 124 files written;
  `diff -r` against the worktree: identical; `check --root` on it: passes.
- `gen:resource` with the real drizzle-kit after the refactor: `pnpm gen:resource probe-things`
  wrote the feature and `…_create_probe_things`, `--remove probe-things` took it all back
  (`git status` as before); with a stray table added to `schema.ts` it refused with the drift
  message and changed nothing.
- No UI change (frontend only changed a spec), so no e2e run; no workflow changed.

## Notes for Next Session

- Out of scope, for feat-401 (`new-project`): `strip` / `add` move files and slot lines only.
  `env`, `packages` (dependencies: a strip would need a lockfile update), `migrations` (the
  chain: `support_module` builds on `ai_module`), `sql`, `infrastructure`, `docs` and `inBase`
  are declared and checked, not applied. A stripped tree is not a working app yet: tables in
  `schema.ts`, `shared` contracts, locales, base tests that mention the modules (listed in the
  inventory) stay; `ai.md` is linked from other pages.
- `AiDisclosureBanner.vue` / `AiPolicy.vue` → `support` needs an `App.vue` slot (feat-401 or its
  own feature).
- `make check-fast` does not run `verify-modules` (it is part of `make check`).
- Pre-existing, out of scope: CI `quality` fails the `/login` cold-start budget on `dev`.

## Review fixes

- Inventory: the prompt seed files (`seed.ts`, `seed-prompts.ts`, `seed.spec.ts`,
  `seed.pg.test.ts`) are listed under `support`, no longer under `ai`.
- `scripts/modules.mjs check --root <dir>` counts the manifests of the tree it checked.
- After the fixes: `node --test scripts/modules.test.mjs` 13/13; `make check` exit 0 (scripts 207,
  backend 288/4272, frontend 144/2039, api-playground 12/129, landing 6/103,
  `verify-modules: 2 manifests and the profiles match the tree`). No backend/DB/UI/docs-site change, so
  test-pg / test-redis / docs results above stand.
