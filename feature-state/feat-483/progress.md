# feat-483: Unsafe type assertion ratchet

Plan: docs/quality/code-quality-gaps.md, "P1. Небезпечні приведення типів".
Branch: chore/feat-483-unsafe-assertion-ratchet (from origin/dev 34c1eb68). Owner: claude.

## State

- [x] baseline `./init.sh` on 34c1eb68: green (backend 331 files / 4633 tests, frontend 160 / 2172,
      landing 6 / 103, scripts 324)
- [x] rule enabled per layer, eslint-guard updated
- [x] ratchet: ESLint's own suppressions (`eslint-suppressions.json`) + guard test
- [x] external-data casts → ArkType parsing (bounded, backend app/ and vendor/)
- [x] docs: reference/toolchain.md and reference/scripts.md, both locales

## Decisions

- **Mechanism: native ESLint suppressions** (ESLint 10.14, `--suppress-rule`), not a custom
  script. They run inside the existing `pnpm lint` (no second type-aware pass) and ESLint already
  fails on the three cases of the plan (new file, grown count, dropped count: exit 2 "There are
  suppressions left that do not occur anymore"). Two gaps closed by `scripts/eslint-guard.test.mjs`:
  an entry whose file is gone or ignored (ESLint only looks at linted files) and a suppression of
  any other rule (the file would otherwise accept `--suppress-all`).
- Paths in the file are relative to the cwd, so frontend/landing `lint` and `lint:check` now run
  from the root (`cd ../.. && eslint packages/<pkg>`); check-fast runs the full lint when the file
  changes. Prettier ignores the file (ESLint writes two-space JSON).
- Relaxed, with reasons in the configs and eslint-guard: tests (`*.spec.ts`, `*.test.ts`,
  `__tests__`, e2e), backend `src/test-support` (fixtures and partial fakes, not in the build),
  plain JS (no types), and the ADR 0007 brand constructor modules (`shared/src/brand(s)`,
  `app/shared/domain`, `database/ids.ts`): making a brand is the cast.
- Justified casts kept with `eslint-disable-next-line ... -- reason`: `arkValidator` (generic T vs
  ArkType's distilled output), the user event bus local delivery (payload checked by the
  broadcast service).

## Counts (ESLint JSON report, rule `@typescript-eslint/no-unsafe-type-assertion`)

| Area                                              | measured with rule on everywhere* | relaxed | fixed | baseline      |
| ------------------------------------------------- | --------------------------------- | ------- | ----- | ------------- |
| backend app                                       | 90 in 33 files                    | 28      | 16    | 46 in 24      |
| backend vendor                                    | 60 in 24                          | 0       | 8     | 52 in 20      |
| backend other (config, scripts, db, test-support) | 33 in 22                          | 24      | 0     | 9 in 9        |
| shared                                            | 20 in 8                           | 11      | 0     | 9 in 7        |
| frontend                                          | 68 in 34                          | 2       | 0     | 66 in 33      |
| landing                                           | 2 in 1                            | 0       | 0     | 2 in 1        |
| documentation/.vitepress                          | 3 in 1                            | 0       | 0     | 3 in 1        |
| **total**                                         | **276 in 123**                    | 65      | 24    | **187 in 95** |

\* production code plus backend test-support and one frontend `*.spec.ts` outside `__tests__`.

Converted to ArkType parsing: OAuth provider answers (object check, GitHub `/user/emails` entries,
Facebook `picture`), the Redis replies of RESERVE/SETTLE/CAPTURE (MFA ticket), session index
(ZREVRANGEBYSCORE pipeline, pending prepare/activate scripts) and the sliding-log script, the
session meta JSON, the TOTP setup read from the session, the user event bus envelope and
`session_auth_changed` payload, `support_messages.screenshots` (jsonb), `build-meta.json`.
Left in the baseline: the OpenAI stream adapter (lenient chunk reading, a schema would change what
it accepts), validated-payload casts in vendor/start and routing, Sentry scrubbing, frontend.

## Ratchet failure cases (outputs)

```
### Case 1: new report in a file not listed (packages/backend/src/app/http/csrf-guard.ts)
$ pnpm exec eslint packages/backend/src/app/http/csrf-guard.ts
  135:55  error  Unsafe type assertion: type 'string' is more narrow than the original type  @typescript-eslint/no-unsafe-type-assertion
✖ 1 problem (1 error, 0 warnings)
exit=1

### Case 2: count grew in a listed file (packages/backend/src/config/database.ts, listed with 1)
$ pnpm exec eslint packages/backend/src/config/database.ts
  50:71  error  Unsafe type assertion: type '"false" | "true" | "require"' is more narrow than the original type  @typescript-eslint/no-unsafe-type-assertion
  78:55  error  Unsafe type assertion: type 'string' is more narrow than the original type                        @typescript-eslint/no-unsafe-type-assertion
✖ 2 problems (2 errors, 0 warnings)
exit=1

### Case 3: count dropped in a listed file (database.ts: its one cast removed)
$ pnpm exec eslint packages/backend/src/config/database.ts
There are suppressions left that do not occur anymore. To resolve this, re-run the command with `--prune-suppressions` to remove unused suppressions. To ignore unused suppressions, use `--pass-on-unpruned-suppressions`.
exit=2

### Case 3b (guard): an entry whose file is gone, and a foreign rule added by hand
$ node --test scripts/eslint-guard.test.mjs
packages/backend/src/app/removed-module.ts: no such file; remove its entry from eslint-suppressions.json
packages/backend/src/config/database.ts: @typescript-eslint/no-explicit-any is suppressed; only @typescript-eslint/no-unsafe-type-assertion has a ratchet (fix the code, do not suppress a rule)
ℹ fail 1
```

## Evidence of Completion

- `make check` on 58e5c203: exit 0. Makefile 72 targets, compose, 7 modules, skills, format,
  typecheck, lint (with eslint-suppressions.json), bundle graph 859 modules, cold start /login
  143.1 KB of 147.5 KB, i18n, migration drift; tests: backend 331 files / 4642, frontend 160 /
  2172, landing 6 / 103, shared 177, documentation 51, scripts 326. (An earlier run hit the known
  flaky `upload-limits.transport.spec.ts`, passed alone 7/7.)
- `make test-redis` (REDIS_TEST_URL db 15): `test-summary: redis executed 259, skipped 0, failed 0`.
- `make test-pg` (throwaway `vibe_test_feat483` on the local 5432 server, dropped after):
  `test-summary: pg executed 797, skipped 0, failed 0`.
- `pnpm docs:build && pnpm docs:verify`: `verify-dist: all checks passed`.
- `pnpm --filter landing lint:check` (now from the root): clean.
- Golden path by hand: the three ratchet failure cases and the guard case above, run on real
  files and restored.
- Frontend runtime code is unchanged (config and package scripts only), so no e2e run.

## Notes for Next Session

- Not enforced: a reason after `--` on an eslint-disable (no eslint-comments plugin installed).
