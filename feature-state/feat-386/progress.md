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

## Notes for Next Session

- After #1188 merges: merge origin/dev, check the http-routes.ts anchors (last
  `from '#app/features/…/routes.js'` import, `] satisfies HttpRouteList`), rerun the acceptance.
