# feat-415 — Error reporters survive a sync throw; guide records the squash

Task list: docs/plan/template-simplification-f4-tasks.md (Виправлення після рев'ю Ф4, feat-415). Review of Ф4,
findings 4–5.

## State

- Done 2026-12-10. The error reporter ports (backend `app/services/observability/error-reporter.ts`, frontend
  `utils/error-reporter.ts`) run `flush()` / `init()` of each reporter through `settle()`: a synchronous throw and a
  rejection both become the fallback (`false` / `undefined`), so the next reporters still run. Tests on both sides.
- `guide/new-project.md` (uk + en): the "not done yet" squash bullet under Plan removed; step 3 records the feat-412
  result (base: one migration `…_init`; full: five, `…_init` plus `ai`, `support`, `oauth`, `push`).

## Evidence of Completion

- `make check`: exit 0 — backend 4289, frontend 2061, shared 171, api-playground 129, landing 103, scripts 235 (first
  run: the load-timing test `upload-limits.transport.spec.ts` failed once, unrelated; rerun green). Run on the tree
  before the rebase onto a999cf1d, which only changes `.github/actions/setup/action.yml` (not used by `make check`).
- The new tests fail on the old ports (backend: flush that throws at once; frontend: init that throws at once) and
  pass with `settle()`.
- `pnpm docs:build && pnpm docs:verify`: passed.
- Golden path by hand: `newProject` base → migrations `20261017193054_init` only; full → `…_init`, `…_ai_module`,
  `…_support_module`, `…_oauth_module`, `…_push_module` (five), as the guide now says.
- Not run: frontend e2e (no UI change: only the port's failure path), test-pg / test-redis (no DB or Redis code).
