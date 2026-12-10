# Issue tracker: feature registry (custom process)

This repo does not use GitHub Issues. Work is tracked by the feature registry and the plans,
under [the feature workflow](./workflow.md) (solo mode) or [team mode](./team-mode.md).

- **Ticket** = one entry in `feature_list.json` (`features[]`): `id` (`feat-XXX`, next free
  number, see Archive below), `name`, `description`, `owner`, `branch`, `dependencies` (feat ids),
  `status` (`not-started` | `in_progress` | `review` | `blocked` | `done` | `cancelled`),
  `evidence`.
- **Merged state is on `dev`** (`git fetch && git show origin/dev:feature_list.json`). In solo
  mode a feature in progress has its row on its branch and open PR until the merge: check
  `gh pr list --base dev` too.
- **Archive**: finished and cancelled features are moved out of the registry into
  `docs/history/features-archive.json` (id, name, status, PRs, one line of evidence). Rows
  finished before 2026-12-07 are in full in `feature_list.json` at the git tag `history-2026-12`
  (`git show history-2026-12:feature_list.json`). Only an archived entry with `status: "done"` satisfies a
  dependency (a `cancelled` one never does); every archived id stays reserved: the next free number is after the highest id in both files and in open PRs.
- **Spec / plan** = `docs/plan/<topic>-plan.md` (Ukrainian), optionally `<topic>-tasks.md`. The
  registry entry's `description` points at the plan.
- **Per-feature working state** lives on the feature branch in
  `feature-state/<feat-id>/progress.md` and `session-handoff.md`, removed by the feature's last
  commit (solo) or its "Mark done" PR (team).

## Conventions

- **Create a ticket**: in solo mode, the feature's own PR adds the row; a plan registers several
  `not-started` rows at once through a PR to `dev`. Do not start a ticket on your own initiative.
- **Read a ticket**: the row (on `dev` or on its branch), the plan it points at, and on its branch
  `feature-state/<feat-id>/progress.md`.
- **List open tickets**: rows whose `status` is not `done` or `cancelled`, plus open PRs.
- **Blocking / dependencies**: the `dependencies` array. A ticket is startable when every
  dependency has `status: "done"` in the registry or in the archive; a `cancelled` dependency
  blocks it until the plan names another.
- **Parent / child**: a plan in `docs/plan/` groups its feat entries; children reference the
  plan in `description`.
- **Comment / discussion**: on the PR that implements the feature (`gh pr comment`).
- **Status change**: solo — a commit on the feature branch; team — a separate PR to `dev`.
- **Close**: solo — the last commit moves the row to the archive with short `evidence` and
  deletes `feature-state/<feat-id>/`, then the PR is merged; team — the "Mark feat-XXX done" PR
  does the same. A feature that will not be built is `cancelled` with the reason as its
  `evidence` and archived the same way, never deleted.

## When a skill says "publish to the issue tracker"

Write or update the plan in `docs/plan/` and propose new `feat-XXX` entries; open the PR to
`dev` only when the user asks. Never run `gh issue create`.

## When a skill says "fetch the relevant ticket"

Read the entry from `origin/dev:feature_list.json` (or its open PR) and the plan it points at.
