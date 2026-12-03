# feat-333 — progress

Branch `fix/feat-333-rule-tests-single-run` from `origin/dev` @ `e01f4885` (registry #1058).

## State

Complete; ready for `review`. Final proof is the `quality` job of the release PR #1057.

## Cause

The release PR #1057 failed `quality`: in `make test`, 13 invalid cases of
`scripts/eslint-rules/no-floating-result.test.mjs` threw inside the TypeScript checker
(`errorNoModuleMemberSymbol` while resolving `import { Ok, type Result } from 'better-result'`,
then `Cannot read properties of undefined (reading 'includes')` while printing it). The tests had
never run on CI before: feat-326 / feat-331 went into `dev`, which has no CI.

Reproduced: a fresh Linux container (`node:24`, `pnpm install --frozen-lockfile`) passes 27/27,
the same with `CI=true` fails 13/27, and so does the local checkout with `CI=true`. typescript-eslint
infers a single run when `CI` is set and builds the program from the files on disk instead of the
code RuleTester passes for `fixtures/file.ts`, so the fixture's import (and the lib) do not resolve.
The older notes in `no-brand-cast.test.mjs` ("the checker of the CI runner does not load the default
lib") described the same effect without the cause.

## What changed

- `scripts/eslint-rules/no-floating-result.test.mjs` and `no-brand-cast.test.mjs` (both
  RuleTesters): `disallowAutomaticSingleRunInference: true` in `parserOptions`, with the reason.
- Comments that blamed the CI runner's lib now point at the cause; the self-contained
  declarations in the no-brand-cast header stay.

## Evidence of Completion

- `CI=true node --test 'scripts/eslint-rules/*.test.mjs' 'scripts/*.test.mjs'`: before 120/133
  (13 fail), after `tests 133, pass 133, fail 0`; without `CI` 133/133 both before and after.
- Linux container (`node:24`, fresh `pnpm install --frozen-lockfile`, `CI=true`): `tests 133,
pass 133, fail 0`.
- **`CI=true make check`** (2026-12-03): exit 0. lint 0 errors (3 pre-existing frontend
  warnings); `check-bundle-graph: 845 modules`; `/login max 131.6 KB (uk), budget 133.8 KB`;
  backend `275 / 4130`; frontend `131 / 1871`; landing `6 / 103`; api-playground `11 / 122`;
  shared `tests 168, fail 0`; scripts `tests 133, pass 133, fail 0`.
- No product code changed; PG / Redis not in scope.

## Notes for Next Session

- After the merge into `dev`, the release PR #1057 reruns its checks; record the `quality` result
  in the done PR.
