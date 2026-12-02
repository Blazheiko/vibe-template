# feat-326 — progress

Spec: `docs/plan/typescript-hardening-2-spec.md` (feat-326). Branch `chore/feat-326-no-floating-result`
from `origin/dev` @ `72925731` (registry with feat-326 `in_progress`, #1022).

## State

Rule, tests, config and ADR sentence written. **Not ready for review:** the backend lint with the
rule enabled (the findings list) and the final `make check` have not completed. The host was out
of memory (19 GB of 20 GB swap used by parallel worktrees): the baseline `eslint .` ran 77 min
and was stopped, and the backend lint run was killed by the harness for low memory.

## What changed

- `scripts/eslint-rules/no-floating-result.mjs`: type-aware rule. Reports an expression statement
  (not an assignment) or a `void` operand whose type, or awaited type, is a better-result Result.
  A Result is an instance of the `Ok` / `Err` class whose declaration is in
  `node_modules/better-result/` or in an ambient `declare module 'better-result'`; a union counts
  when any member is one. So `AppResult`, any alias chain and a renamed import are caught; a local
  class named `Ok` is not.
- `scripts/eslint-rules/no-floating-result.test.mjs`: 22 RuleTester cases (12 valid, 10 invalid),
  in the `no-brand-cast` style. Thenable instead of Promise (no default lib on the CI runner).
- `scripts/eslint-rules/fixtures/better-result.d.ts`: ambient stand-in of the package.
- `scripts/eslint-rules/no-floating-result.d.mts`: type declaration, as `no-brand-cast.d.mts`.
- `eslint.config.ts`: one `localRules` plugin object shared by the `no-brand-cast` block and a new
  block enabling `local/no-floating-result` for `packages/backend/src/**/*.ts` (`shared` has no
  Results). ESLint refuses two different objects under one plugin name for the same file.
- `docs/adr/0004-result-for-expected-outcomes.md`: one sentence under «Наслідки».

## Findings

Not yet known (backend lint did not finish, see State).

## Evidence of Completion

- `node --test scripts/eslint-rules/no-floating-result.test.mjs`: `ℹ tests 22`, `ℹ pass 22`,
  `ℹ fail 0`.
- Baseline `make check` before the config change: `format:check` and `typecheck` green; `lint`
  stopped after 77 min (memory pressure), so the rest of the baseline was not run.
- `make check` after the last edit: **not run** (pending).

## Notes for Next Session

1. When the host has memory: `npx eslint packages/backend/src -f json -o lint.json` and list every
   `local/no-floating-result` message (file:line). Fix ≤ ~5 non-behaviour-changing ones; otherwise
   add `// eslint-disable-next-line local/no-floating-result -- feat-XXX (follow-up)` and ask the
   coordinator for the follow-up feature number. Spec tests may also have findings (a test calling
   a service for its side effect): decide whether to exclude `*.spec.ts` / `*.test.ts`.
2. Full `make check`, record the tail with test counts here, then set `review`.
