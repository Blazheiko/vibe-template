# feat-326 — progress

Spec: `docs/plan/typescript-hardening-2-spec.md` (feat-326). Branch `chore/feat-326-no-floating-result`
from `origin/dev` @ `72925731` (registry with feat-326 `in_progress`, #1022).

## State

Complete, ready for review. (The agent's own lint and `make check` runs were killed for low
memory while six worktrees ran in parallel; the coordinator finished the findings and the gate.)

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
  block enabling `local/no-floating-result` for `packages/backend/src/**/*.ts` without tests
  (`shared` has no Results). ESLint refuses two different objects under one plugin name for the same file.
- `docs/adr/0004-result-for-expected-outcomes.md`: one sentence under «Наслідки».

## Findings

Coordinator run on the whole `packages/backend/src` (2026-12-02): **0 in non-test code**; 101 in
tests (`*.spec.ts` 63, `*.pg.test.ts` 37, `*.redis.test.ts` 1), all of them a service call made
for its side effect in the arrange step (seed a user, issue a token, upload an object) before
the assertions. None is a swallowed production error, so none is fixed and no follow-up feature
is needed. The rule is scoped to non-test files (`*.spec.ts`, `*.test.ts`, `src/test-support/**`
ignored); ADR 0004 says so.

## Evidence of Completion

- `node --test scripts/eslint-rules/no-floating-result.test.mjs`: `ℹ tests 22`, `ℹ pass 22`,
  `ℹ fail 0`.
- Baseline `make check` before the config change: `format:check` and `typecheck` green; `lint`
  stopped after 77 min (memory pressure), so the rest of the baseline was not run.
- `make check` after the last edit (coordinator, 2026-12-02, merged with dev @ `67d82f91`):
  exit 0. `verify-makefile: 55 targets OK`; lint 0 errors (3 pre-existing frontend warnings);
  `check-bundle-graph: 844 modules`; backend `Test Files 275 passed (275)`, `Tests 4120 passed
(4120)`; frontend `131 / 1862 passed`; landing `6 / 103`; api-playground `11 / 115`; shared
  `164 / 0 fail`; documentation `26`; scripts (incl. the 22 rule tests) `tests 69, pass 69,
fail 0`.
- PG / Redis suites: not in scope (a lint rule; no runtime code changed).

## Notes for Next Session

- None: the next step is review and merge.
