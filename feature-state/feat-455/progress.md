# feat-455: Ф5 documentation fixes

## State

In progress (owner: claude). Branch `feat/feat-455-f5-docs` from `origin/dev` @ 2816c771.

Scope: the audit of the public docs of the Ф5 features (feat-445…450) on dev @ 2816c771, both
locales, plus one code change: `success-status.spec.ts` derives the expected success statuses
from the route table instead of a hand-kept table.

## Baseline

`./init.sh` (make init → make check): every package suite green (backend 330 files / 4590 tests,
frontend 150 / 2071, landing 6 / 103). The run ended red only in `scripts/new-project.test.mjs`
("the template checkout is unchanged"): I had started editing docs in the worktree while the
check ran, and that test compares `git status` before and after. Self-inflicted, not a baseline
defect; the final `make check` runs on a still tree.

## Items

(filled in as the work goes; see the PR table)

## Evidence of Completion

(pending)

## Notes for Next Session

(none yet)
