# feat-352 progress

Plan: `docs/plan/register-identifier-plan.md` (Р2, Р3). Tasks: `docs/plan/register-identifier-tasks.md`
(B0–B10). Branch: `feat/feat-352-register-form` from `origin/dev` @ `aad0e3d6` (start PR #1132;
feat-351 done in #1131).

## Current state

- B0: registry PR #1132 merged (`in_progress`), worktree `../itvibe-feat-352`, `./init.sh` green.

## Baseline (B0, `./init.sh` on `aad0e3d6`)

- `make check` green. Unit tests: backend 279 files / 4171 tests, frontend 137 / 1955,
  api-playground 12 / 129, landing 6 / 103.
- `e2e-visual` references taken on the base commit with `CI=1 pnpm test:visual
--update-snapshots` (local only, `e2e-visual/__screenshots__/` is git-ignored); machine:
  macOS (Apple Silicon), Chromium of Playwright 1.64.1.

## Evidence of Completion

_pending_

## Notes for Next Session

- Worktree: `../itvibe-feat-352` (the main checkout carries someone else's change to `AGENTS.md`
  and a dev server on 5173: run e2e with `CI=1`).
- Firefox projects cannot launch on this machine ("Could not find profile folder").
