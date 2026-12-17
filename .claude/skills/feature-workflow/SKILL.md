---
name: feature-workflow
description: >
    Starts, resumes and finishes a feat-XXX feature of this repository in solo mode: the next free
    id, the branch from origin/dev, the registry row and feature-state progress.md, the Definition of
    Done evidence, the PR to dev and the last commit that moves the row to the archive. Use it when
    the user asks to start, take, continue or finish a feature, to add one new feature to the
    registry, or to open its PR. Registering the features of a plan is the plan-to-features skill.
---

# Feature workflow

The source of truth is `docs/agents/workflow.md` (several owners in parallel:
`docs/agents/team-mode.md`). **Read it first.** This skill adds only the commands that do its
mechanical steps; if the two disagree, the workflow page wins: tell the user the skill is stale.

## Starting

1. **Which feature.** `git fetch`, then `git show origin/dev:feature_list.json` and
   `gh pr list --base dev`. Start a `not-started` feature only when the user names it and its
   `dependencies` are `done` in `docs/history/features-archive.json`. "Take the next feature" lists
   the candidates and asks which one. New work without a row gets the next free id:

    ```bash
    make feature-next-id            # pnpm feature:next-id; ARGS="--count 3" for a range
    ```

    It reads the registry, the archive (working tree and `origin/dev`), the remote branches and the
    open PRs, so the id it prints is free. Done: the id is printed without a warning.

    Registering one feature without starting it: a `not-started` row with every field of the
    `schema` (`owner: ""`, a `branch` named after the id), in its own PR to `dev`, like
    `plan-to-features` without the plan.

2. **Branch and first commit.** A clean tree (someone else's changes: a `git worktree`), a branch
   from `origin/dev`, a first commit that sets the row to `in_progress` (or adds it) and adds
   `feature-state/<feat-id>/progress.md`. Done: the commit is pushed.
3. **Baseline.** `./init.sh`. Red: record the command and output in `feature-state/<feat-id>/progress.md` and stop.
   Done: green.

## Working

`make check-fast` is the inner loop; `make check` is the gate before the PR (one at a time on a
machine). `feature-state/<feat-id>/progress.md` keeps the state and "Notes for Next Session".

## Finishing

1. **Evidence** in `feature-state/<feat-id>/progress.md` under Evidence of Completion, then in the PR description: the
   `make check` result with the test counts; by scope `pnpm --filter frontend test:e2e`,
   `make test-e2e-landing`, `pnpm docs:build && pnpm docs:verify`, and the `test-summary:` lines of
   `make test-pg` / `make test-redis` (`SKIPPED, NOT VERIFIED` is not evidence); the golden path
   checked by hand. Done: every check the scope calls for has its line.
2. **PR** to `dev` (`gh pr create --base dev`) with that evidence.
3. **Last commit**, after any review:

    ```bash
    make feature-finish ARGS="<feat-id> --pr '#<n>' --evidence '<PR and check results with counts>'"
    ```

    It moves the row to the archive as `{ id, name, status, prs, evidence }`, deletes
    `feature-state/<feat-id>/` and refuses a missing row, an archived id, a `done` without a PR and a
    multi-line evidence (`--status cancelled`: the reason is the evidence). Commit and push.
    Done: no row of the feature in `feature_list.json`, its entry in the archive, no
    `feature-state/<feat-id>/`.

4. **Merge** with a merge commit, only when the user says so.
