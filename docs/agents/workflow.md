# Feature workflow (solo mode)

The default way to work on this repository: one owner (a human, or an agent working for them)
takes one feature at a time, and **one PR carries the whole feature**: its registry row, its
code and its evidence. When several owners work in parallel, switch to
[team mode](./team-mode.md).

These rules apply to **implementation** sessions. Analysis, code review, questions and
consultations only read: they pick no feature, change no status, create no branch and make no
commits. Never start a `not-started` feature on your own initiative.

## The registry

`feature_list.json` lists only the features that are planned or in progress; `dev` holds the
merged state. A finished feature leaves it (see Finishing). Fields: `id` (`feat-XXX`), `name`, `description`, `owner`, `branch`, `dependencies`,
`status` (`not-started` | `in_progress` | `blocked` | `review` | `done` | `cancelled`),
`evidence`.

- Finished features are indexed in `docs/history/features-archive.json`: id, name, status, PRs
  and one line of evidence (rows finished before 2026-12-07 in full at the git tag
  `history-2026-12`). An entry with `status: "done"` satisfies `dependencies` (a `cancelled` one
  never does), and every archived id stays reserved: a new
  id is the next after the highest in both files and in open PRs.
- A `cancelled` feature is not built; the reason is its `evidence`. It moves to the archive like a
  finished one, so its id stays valid.
- A plan in `docs/plan/` may register several features at once (`not-started`) through a PR to
  `dev`; the description points at the plan.

## Session start

1. Check the working tree: `git branch --show-current`, `git status`. Never discard, stash or
   overwrite changes you did not make; if the tree is dirty with someone else's work, or you must
   switch branches, use a separate `git worktree`.
2. `git fetch`, then read `git show origin/dev:feature_list.json` and the open PRs
   (`gh pr list --base dev`): a feature in progress has its row only on its branch until merge.
   Find the feature that matches the request and whose `owner` is you (or the human you assist):
    - open PR or branch with your feature: continue it on that branch;
    - `not-started` on `dev`: start it only when the request asks for it and its `dependencies`
      are `done`;
    - `blocked`: read the blocker in `progress.md` on the branch and report it; resume once it
      is resolved;
    - no matching feature: do not expand scope. If the request asks for the work, it becomes a
      new feature (next free id: `make feature-next-id`) in its own PR; otherwise propose it.
3. **Start a feature:** branch from `origin/dev` (the name in `branch`, e.g.
   `chore/feat-360-dev-commands`). The first commit sets the row to `in_progress` (or adds it) and
   creates `feature-state/<feat-id>/progress.md`.
4. Resuming: read `feature-state/<feat-id>/progress.md` (state, blockers, "Notes for Next
   Session") and, if present, `session-handoff.md`.
5. Run `./init.sh` (install, `make check`, build) before making changes; in a dirty tree run it
   in a clean worktree of `origin/dev`. If it fails, record the command and output in
   `progress.md`, then either fix it (when that is the request) or stop and report. Do not build on
   a red baseline.
6. One feature at a time per owner. Stay within its scope; new work becomes a new feature.

## State files

`feature-state/<feat-id>/progress.md` (and `session-handoff.md` when work is unfinished) live on
the feature branch. Never use root-level `progress.md` / `session-handoff.md`. They leave the
tree in the feature's last commit; they stay readable in the history of its PR.

## Definition of Done

Recorded under **Evidence of Completion** in `progress.md` and repeated in the PR description:

- `make check` clean (build `shared`, Makefile and compose checks, `format:check`, `typecheck`,
  `lint`, bundle graph, cold start, i18n check, migration drift, `test`);
- by scope: `pnpm --filter frontend test:e2e` for UI; `make test-e2e-landing` for the landing;
  `make test-pg` / `make test-redis` for backend DB or Redis code;
  `pnpm docs:build && pnpm docs:verify` for documentation;
- PG and Redis suites skip without `PG_TEST_URL` / `REDIS_TEST_URL`, so a running service or a
  green `pnpm test` proves nothing: record the `test-summary:` line that `make test-pg` / `make test-redis` print (executed, skipped, failed; `SKIPPED, NOT VERIFIED` means the suite did not run);
- the golden path checked by hand, described.

## Finishing

1. Open the PR to `dev` (`gh pr create --base dev`) with the evidence in its description.
2. The last commit of the branch moves the row out of `feature_list.json` into
   `docs/history/features-archive.json` as `{ id, name, status: "done", prs, evidence }`
   (`evidence`: the PR and one line of check results with counts) and deletes
   `feature-state/<feat-id>/`: `make feature-finish ARGS="<feat-id> --pr '#<n>' --evidence '<line>'"`. The full evidence stays in the PR and in the history of
   `progress.md`.
3. If someone reviews, they review before that commit; the row may say `review` meanwhile.
   Review comments are addressed on the branch, no new scope.
4. Merge into `dev` with a merge commit. Nothing else: no status PR, no "Mark done" PR.

`blocked`: commit the status and the reason in `progress.md` on the branch and leave the PR open
(draft).

## End of session

Only for implementation sessions, only your own changes within the active feature: commit and
push the branch with an updated `progress.md` (current state, files changed, next step); if work
is unfinished, fill `session-handoff.md`. If push is unavailable, keep the commit locally and
report why.
