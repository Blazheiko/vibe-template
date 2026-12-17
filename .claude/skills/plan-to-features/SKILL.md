---
name: plan-to-features
description: >
    Registers the steps of a plan in docs/plan/ as not-started features in feature_list.json: a
    range of free ids, rows with dependencies, one PR to dev. Use it when the user asks to register,
    create or add the features of a plan. Starting or finishing one feature is the feature-workflow
    skill.
---

# Plan to features

The source of truth is "The registry" in `docs/agents/workflow.md` and the `schema` block at the
top of `feature_list.json`. If they and this skill disagree, they win: tell the user the skill is
stale.

Registering only adds rows: no feature starts, no `feature-state/` folder is made.

## Steps

Each step is done when its check holds.

1. **The steps.** Read the plan and list the steps that are each one PR. Ask the user only what the
   plan leaves open: which steps to register now, their order. Done: the user agreed on the list.
2. **Ids.** `make feature-next-id ARGS="--count <n>"`: a range in plan order. Done: printed without
   a warning.
3. **Rows**, one per step, every field of the `schema`: `status: "not-started"`, `owner: ""`, a
   `branch` named after the id (`chore/<feat-id>-<slug>`, `fix/…` or `feat/…`), a `description` that
   names the plan and the step, `dependencies` only on ids of this range or on entries `done` in
   `docs/history/features-archive.json`. Done: each dependency resolves; no cycle.
4. **The plan.** Add a table step → id to the plan. Done: every registered id is in the plan.
5. **PR.** A branch from `origin/dev`, one commit with `feature_list.json` and the plan,
   `make check` (or at least `make format-check`), a PR to `dev` whose description lists the ids.
   Merge only when the user says so.
