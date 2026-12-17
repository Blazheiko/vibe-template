# feat-473: Project skills from the skills plan

## State

In progress on `chore/feat-473-project-skills`. Plan: `docs/plan/project-skills-recommendations.md`.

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

(pending)
