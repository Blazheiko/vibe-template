# Writing a project skill

Rules for the shared skills in `.claude/skills/<name>/` (checked by `make verify-skills`, part of
`make check`). Written for `mattpocock-skills:writing-for-agents`; proven on feat-454, feat-471 and
feat-473.

- **Thin.** A skill points at the document that is the source of truth and ends each step on a
  "Done:" check, like `scheduled-job`. When the skill and the document or the code disagree, the
  code wins and the skill tells the user it is stale.
- **Mechanics in a script.** What can run deterministically is a generator or a script
  (`pnpm gen:resource`, `pnpm gen:screen`, `make feature-next-id`); the skill calls it. A skill links
  to the rules of `docs/agents/` and `AGENTS.md` rather than restating them.
- **Long sections in `references/`,** loaded only on the branch that needs them.
- **Base profile only.** Examples, paths, `make` targets and `pnpm` scripts come from the `base`
  profile; anything else is a placeholder (`app/modules/<name>/`), or `make verify-skills` fails in
  a `PROFILE=base` project. What only the template has (`make new-project`, the module profiles) is
  written without backticks, so the check skips it.
  A file that exists only after a generator runs is a placeholder too (`features/<name>/schemas.ts`).
- **Description:** no angle brackets, at most 1024 characters, triggers written as actions ("add",
  "create"). A question only reads: no branch, no status, no commit.
- **Triggers do not overlap.** Each description of a pair of neighbours names the boundary
  (`scheduled-job` / `background-job`, `backend-feature` / `db-migration`, `feature-workflow` /
  `plan-to-features`).
- **No merge.** A skill opens a PR; merging is the owner's decision.
- **Same PR.** A change to a pattern a skill describes updates the skill in the same PR.

## The skills

| Skill              | For                                                                 |
| ------------------ | ------------------------------------------------------------------- |
| `backend-feature`  | a new backend resource (`pnpm gen:resource`)                        |
| `frontend-screen`  | a screen over a resource (`pnpm gen:screen`), or a page without one |
| `scheduled-job`    | periodic work in the scheduler                                      |
| `background-job`   | work run once with retries in the job queue                         |
| `db-migration`     | a change to an existing table                                       |
| `env-variable`     | a backend env variable                                              |
| `docs-page`        | the bilingual documentation                                         |
| `template-module`  | an optional module of the template                                  |
| `feature-workflow` | starting and finishing a `feat-XXX`                                 |
| `plan-to-features` | registering the features of a plan                                  |
