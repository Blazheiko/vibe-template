# feat-359 progress

Phase Ф1 of `docs/plan/template-simplification-plan.md`, process part: a short AGENTS.md and solo
mode. Branch `chore/feat-359-solo-mode` from `origin/dev` after registry #1159.

## Baseline

`./init.sh` on a clean worktree of `origin/dev`: exit 0 (backend 4171, frontend 2017, api-playground 129, landing 103, shared 168, docs 26, scripts 140).

## Changes

- **AGENTS.md** 130 lines / 16 KB → 54 lines / 6 KB: what the repo is, working on a feature
  (six rules and pointers), branches and CI, commands, documentation, skills, toolchain notes,
  style/tests/commits. Every rule of the old file is kept, moved or covered:
    - startup workflow, state files, Definition of Done, finishing, end of session →
      `docs/agents/workflow.md` (solo mode);
    - multi-worker rules (coordination branches, status PRs on `dev`, "Mark done" PR, one owner per
      row) → `docs/agents/team-mode.md`;
    - "Branches and CI" stays (the workflows' comments point at it).
- **Solo mode** (default): one PR per feature. Its first commit sets the row to `in_progress`
  (or adds it) and creates `feature-state/<id>/`; its last commit sets `done` with short
  `evidence` and deletes `feature-state/<id>/`; merge commit into `dev`. No status PRs, no "Mark
  done" PR. A plan may still register several `not-started` rows on `dev` at once. Open PRs are
  read together with `origin/dev:feature_list.json`, since an in-progress row lives on its branch.
- **Team mode**: the previous process, chosen by stating it at the top of AGENTS.md.
- `docs/agents/issue-tracker.md`, the Workflow page (both locales: new "Two modes" section,
  session start, statuses diagram with `in_progress → done`, closing), the `backend-feature` and
  `scheduled-job` skills (step 0) and README "Workflow & conventions" follow.

This feature itself closes the solo way: its last commit sets `done`; no "Mark done" PR.

## Evidence of Completion

- `make check`: exit 0. Tests passed: backend 4171, frontend 2017, api-playground 129, landing
  103, shared 168, documentation 26, scripts 140.
- `pnpm docs:build && pnpm docs:verify`: exit 0, `verify-dist: all checks passed`.
- PG / Redis / e2e: not run, documentation and process files only.

## Golden path

Read AGENTS.md → `docs/agents/workflow.md` as a new session would: the start, the first commit,
the finish and the merge are each one step, and nothing in the old AGENTS.md is lost (compared
section by section above).
