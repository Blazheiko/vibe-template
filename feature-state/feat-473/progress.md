# feat-473: Project skills from the skills plan

## State

Review on `chore/feat-473-project-skills`. Plan: `docs/plan/project-skills-recommendations.md`.

## Done so far

- `scripts/feature-registry.mjs` (`next-id`, `finish`) + `scripts/feature-registry.test.mjs` (6 tests);
  `make feature-next-id`, `make feature-finish`, pnpm `feature:next-id`, `feature:finish`; documented in
  `documentation/{,en/}reference/{make,scripts}.md`.
- Skills: `docs-page`, `feature-workflow`, `plan-to-features`, `db-migration`, `env-variable`,
  `template-module`; `frontend-screen/references/custom-view.md` + pointer and description.
- `docs/agents/skills.md` (rules + list), AGENTS.md pointer, `docs/agents/workflow.md` names the commands.
- JSON roundtrip: `JSON.stringify(…, null, 4)` + prettier reproduces `feature_list.json` and the archive
  byte for byte.

## Baseline

`./init.sh` on the branch failed only on `documentation` drift tests for the two new Makefile targets and
pnpm scripts (added by this feature before init finished); fixed by documenting them (51/51 pass).

## Evidence of Completion

- `make check` exit 0: shared 177, landing 103, frontend 2172, backend 4632, root scripts 281 (feature-registry 6), documentation 0 failed.
- `pnpm docs:build && pnpm docs:verify`: all checks passed.
- Base project (`new-project --profile base --no-lockfile`): all 10 skills copied, `verify-skills` ok, `verify-makefile` 70 targets OK, feature-registry tests 6/6, `next-id --offline` → feat-001. The documentation tests there fail only on the missing `yaml` package (no `pnpm install` in the probe).
- By hand: `make feature-next-id` → feat-473 before the push; `finish` on a copy of the registry moved feat-473 to the archive and deleted its feature-state; a repeat and a `done` without `--pr` were refused.
- Not run: `make test-pg` / `make test-redis` / e2e (no backend, frontend or DB code changed).
