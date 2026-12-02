# Issue tracker: feature registry (custom process)

This repo does not use GitHub Issues. Work is tracked by the feature registry and the plans,
under the rules in `AGENTS.md` ("Agent Startup Workflow", "Team Coordination").

- **Ticket** = one entry in `feature_list.json` (`features[]`): `id` (`feat-XXX`, next free
  number), `name`, `description`, `owner`, `branch`, `dependencies` (feat ids), `status`
  (`not-started` | `in_progress` | `review` | `blocked` | `done` | `cancelled`), `evidence`.
- **Canonical copy is on `dev`** (the integration branch, see `AGENTS.md`, "Branches and CI").
  Read it with `git fetch && git show origin/dev:feature_list.json`; a feature branch's copy may
  be stale.
- **Spec / plan** = `docs/plan/<topic>-plan.md` (Ukrainian), optionally `<topic>-tasks.md`.
  The registry entry's `description` points at the plan.
- **Per-feature working state** lives on the feature branch in
  `feature-state/<feat-id>/progress.md` and `session-handoff.md`. They do not stay on `dev`:
  they may sit there briefly between the implementation merge and the "Mark feat-XXX done" PR,
  which deletes them.

## Conventions

- **Create a ticket**: add an entry with `status: "not-started"` through a PR to `dev` from a
  short-lived coordination branch (never from the feature branch). Do not start it yourself.
- **Read a ticket**: find the entry by `id` in `origin/dev:feature_list.json`, then its plan in
  `docs/plan/`, and on its branch `feature-state/<feat-id>/progress.md`.
- **List open tickets**: entries whose `status` is not `done` or `cancelled`.
- **Blocking / dependencies**: the `dependencies` array. A ticket is startable when every
  dependency is `done`.
- **Parent / child**: a plan in `docs/plan/` groups its feat entries; children reference the
  plan in `description`. There is no sub-ticket mechanism beyond that.
- **Comment / discussion**: on the PR that changes the entry or implements the feature
  (`gh pr comment`).
- **Status change**: a separate PR to `dev` that edits only the entry (`not-started` →
  `in_progress` → `review` → `done`), as `AGENTS.md` prescribes.
- **Close**: the "Mark feat-XXX done" PR sets `done`, writes permanent `evidence` and deletes
  `feature-state/<feat-id>/`. A feature that will not be built is `cancelled` with the reason in
  `evidence`, never deleted.

## When a skill says "publish to the issue tracker"

Write or update the plan in `docs/plan/` and propose new `feat-XXX` entries; open the PR to
`dev` only when the user asks. Never run `gh issue create`.

## When a skill says "fetch the relevant ticket"

Read the entry from `origin/dev:feature_list.json` and the plan it points at.
