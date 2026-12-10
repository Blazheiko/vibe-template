# Team mode

Use team mode instead of [solo mode](./workflow.md) when several owners (humans and/or agents)
work on features in parallel. Everything in solo mode applies, with these changes: the registry on
`dev` shows every status change as it happens, and feature branches never touch it, so parallel
branches do not conflict on `feature_list.json`.

Switching: state it at the top of `AGENTS.md` ("This repository works in team mode") so every
session reads it.

## Rules

- **`feature_list.json` is canonical on `dev`.** Read it from `origin/dev`, never from a feature
  branch. Status changes are separate PRs to `dev` from short-lived coordination branches; the
  feature branch never edits the file.
- **Each feature has exactly one `owner` and one `branch`.** Two people cannot share an
  `in_progress` row. Helping with someone else's feature means a PR to their branch, not edits to
  their `feature-state/<feat-id>/progress.md`. A conflict inside one `feature-state/<feat-id>/`
  means two owners of one feature: fix the ownership, not the conflict.
- **Visible transitions:** `not-started` → `in_progress` (PR to `dev`, then create the branch and
  `progress.md`) → `review` (PR to `dev` when the evidence is in `progress.md`) → merge of the
  implementation PR → a separate "Mark feat-XXX done" PR that moves the row into
  `docs/history/features-archive.json` with short `evidence` (PRs, merge commit on `dev`, one line
  of check results) and deletes only that feature's `feature-state/<feat-id>/`. `blocked` is a PR too, with the blocker in `progress.md`.
- **State files may sit on `dev` briefly** between the implementation merge and the "Mark done"
  PR; reviewers read them on the branch before the merge.
- **Dependencies are enforced:** do not start a feature whose `dependencies` are not `done`;
  split the dependency into a smaller feature and finish that first.
