# feat-482: Guard TypeScript flags and ESLint rules

## State

Started on `chore/feat-482-tsconfig-eslint-guard` from `origin/dev` @ `c307251a`.

## Context

Plan `docs/quality/code-quality-gaps.md`, section "P1. Захист TypeScript і ESLint": enable the
missing strict flags in frontend and landing where feasible (exceptions with reasons otherwise),
`scripts/tsconfig-flags.test.mjs` checks the effective `compilerOptions` of every tsconfig, an
ESLint guard checks key rules stay `error` per layer.

## Notes for Next Session

- Baseline `./init.sh` pending.
