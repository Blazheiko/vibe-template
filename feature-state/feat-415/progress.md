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
