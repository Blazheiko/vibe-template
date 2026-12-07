# Issue tracker: feature registry (custom process)

This repo does not use GitHub Issues. Work is tracked by the feature registry and the plans,
under the rules in `AGENTS.md` ("Agent Startup Workflow", "Team Coordination").

- **Ticket** = one entry in `feature_list.json` (`features[]`): `id` (`feat-XXX`, next free
  number, see Archive below), `name`, `description`, `owner`, `branch`, `dependencies` (feat ids), `status`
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
- **Archive**: features finished before 2026-12-07 are indexed in
  `docs/history/features-archive.json` (id, name, status, PRs); their full rows are in
  `feature_list.json` at the git tag `history-2026-12`
  (`git show history-2026-12:feature_list.json`). They count as `done`, and their ids stay
  reserved: the next free number is after the highest id in both files.
- **Blocking / dependencies**: the `dependencies` array. A ticket is startable when every
  dependency is `done` (in the registry or in the archive).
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
