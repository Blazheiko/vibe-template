# feat-346 · api-bypass-lint spec without the type-aware program

## State

Done. `packages/frontend/src/__tests__/api-bypass-lint.spec.ts` lints its samples with exactly the
four guard rules (`no-restricted-imports`, `no-restricted-globals`, `no-restricted-properties`,
`no-restricted-syntax`) and the options the package's real config resolves for the sample file
(`calculateConfigForFile`), on the real parser with `projectService: false`. It no longer builds
the type-aware TypeScript program of the package. A new case checks that each guard rule is on
(severity 2) in the real config.

## Files modified

- `packages/frontend/src/__tests__/api-bypass-lint.spec.ts`

## Measurements (2026-12-04)

Spec alone: 2.82 s → 1.09 s (15 → 16 tests). Spec inside the full run (tree reporter, incl.
`beforeAll`): ≈5.0 s → ≈1.3 s; it was the longest file, now on par with `UserAccount.spec.ts`
(≈1.2 s). The re-audit's 15.5 s was not reproduced here (machine/cache dependent).

Full `vitest run --allowOnly=false`, one warm-up, then before/after alternated in pairs (the
machine load comes mostly from the runs themselves, so alternation keeps both under the same
conditions):

| Pair   | Before  | After   |
| ------ | ------- | ------- |
| 1      | 11.01   | 10.09   |
| 2      | 10.94   | 10.17   |
| 3      | 10.87   | 10.40   |
| 4      | 10.97   | 10.29   |
| 5      | 10.79   | 10.02   |
| median | 10.94 s | 10.17 s |

About −0.8 s (≈7 %). Files 133 / tests 1881 → 1882 (the new rule-presence case). A sixth pair:
10.35 / 9.19.

**The long outliers are machine sleep.** A first pair 5 reported `after 453.78s`; `pmset -g log`
shows `Entering Sleep state due to 'Idle Sleep' … 445 secs` at 12:22:53 during that run. The
604 s outlier recorded in feat-343 fits the same cause. Pair 5 was rerun under `caffeinate -i`.

## Control

`no-restricted-globals` set to `'off'` in `packages/frontend/eslint.config.ts` (temporary,
restored): 2 failed — "takes each guard rule from the real config, switched on as an error"
(`no-restricted-globals: expected +0 to be 2`) and "refuses a hand-written fetch".

## Proposal (out of scope)

`pool: 'vmThreads'` for the remaining jsdom specs (environment ≈56–59 % of the phase time).

## Evidence of Completion

- `make check` (2026-12-04, coordinator): exit 0; backend 4140 passed, frontend 1882, shared 168, landing 103, api-playground 129, documentation 26, scripts 140. Control rerun after the typing fix: `no-restricted-globals` off → 2 failed | 14 passed.
- Spec: 16 passed; eslint, prettier, frontend `vue-tsc --build` clean.
