# feat-386 — `pnpm gen:resource` generator

## State

Implemented; PR #1189 open to `dev`, waiting for review. Branch `feat/feat-386-gen-resource` from
`origin/dev` (2855540b). feat-385 (PR #1188) changes the HTTP registry; when it merges, dev is merged
here and the acceptance run is repeated.

## Files

- `scripts/gen-resource.mjs` (generator + `--remove`), `scripts/gen-resource.test.mjs` (8 tests).
- `package.json` (`gen:resource`), `Makefile` (`gen-resource`).
- `documentation/{,en/}backend/gen-resource.md` (new reference page, tutorials group),
  `documentation/{,en/}reference/{make,scripts}.md`.
- `.claude/skills/backend-feature/SKILL.md` + `evals/evals.json`: the skill runs the generator.

## Evidence of Completion

Baseline (`./init.sh` on 2855540b): green; backend 283 files / 4224 tests, frontend 142 / 2020,
landing 6 / 103, api-playground 12 / 129, scripts 159 / 159.

Branch (0a23214f; later commits change only the generated spec template and the generator test),
throwaway pgvector/pgvector:pg16 on 5442 and redis:7-alpine on 6392:

- `make check`: green (backend 283 / 4224, frontend 142 / 2020, landing 6 / 103, api-playground
  12 / 129, scripts 167 / 167, no schema drift).
- `make test-pg`: 73 files / 734 tests, 0 skipped. `make test-redis`: 22 files / 257 tests, 0 skipped.
- `pnpm docs:build && pnpm docs:verify`: all checks passed.

Acceptance, a throwaway detached worktree of 41bf35ac (`install --offline`, nothing committed):

1. `pnpm gen:resource demo-items`: 14 files + migration `20261208143840_create_demo_items`, 6 files
   edited (shared dist built first: the worktree had none).
2. `make check`: green, backend 285 files / 4233 tests (+2 specs / +9 tests), scripts 167 / 167,
   no schema drift.
3. `pnpm --filter backend test:pg src/app/features/demo-items` (migration applied to a fresh DB):
   1 file / 2 tests passed.
4. `pnpm docs:build && pnpm docs:verify` with the stub pages: all checks passed.
5. `pnpm gen:resource --remove demo-items`: `git status --porcelain` empty.
6. `make check`: green, backend 283 / 4224, scripts 167 / 167.

Earlier acceptance runs found two defects, fixed in 34509e64 (the generated service spec did not
type-check) and 41bf35ac (the generator test refused its fixture when demo-items was in the tree).

Golden path by hand: the generator run, its printed list, `--remove` restoring the tree byte for
byte (git status clean), a taken name refused (`notifications`). HTTP calls against a running app
were not made; the routes are covered by route-contracts/route-access/web-and-api-routes specs
with the feature in the tree, and the repository by its PG test.

## Review fixes (after merging origin/dev with #1188, be920c86)

Review of #1189: `--remove` could delete a hand-written feature. Now every generated file carries
a marker and `--remove` refuses anything without it, files added by hand, and anything on
origin/dev, origin/main, dev or main (`--force` skips only that), with a `git fetch` warning.
Names that clash with imports, globals or shared exports are refused; a failed run restores the
saved text; drizzle-kit has a minimal env, 300 s timeout and its signal in the error.

Final run on ba16e05f (lock; pgvector:pg16 on 5442, redis:7-alpine on 6392):

- generator tests 12/12; `make check` green (backend 283 / 4228, frontend 142 / 2020, landing
  6 / 103, api-playground 12 / 129, scripts 171 / 171, no schema drift);
- `make test-pg` 73 / 734, 0 skipped; `make test-redis` 22 / 257, 0 skipped; docs build + verify;
- acceptance (throwaway worktree): `gen:resource demo-items && make check` green (backend
  285 / 4237), generated PG test 1 / 2, docs build + verify with the stubs,
  `--remove demo-items` → empty `git status`, `make check` green (283 / 4228);
- live golden path (app on 127.0.0.1:3386 against the throwaway PG/Redis, two registered users
  verified in SQL): anonymous 401; create 200 ×2; list newest first; get; patch `body: null`;
  empty patch 400 `nothing_to_update`; empty title / extra field 422; the other user lists [] and
  gets 404 on get/patch/delete of the row; `abc` id 404; delete answers the id, then get 404.

## Notes for Next Session

- None: closed in the last commit of the branch.
