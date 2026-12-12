# feat-429 progress

PR 1 of `docs/plan/backend-app-vendor-split-tasks.md`: step 0 (core boundary check, code-link check,
AGENTS.md line) + step A (`app/validate` → `vendor/validation`, `app/state` → `vendor/start`).

## State

In progress.

## Notes for Next Session

- Baseline from the graph before step A: 10 direct pairs (8 files) + 2 indirect chains (CSP, WS
  upgrade); 29 vendor specs with `app/` links (22 by imports, 7 by `vi.mock` only), as the plan
  counted.
