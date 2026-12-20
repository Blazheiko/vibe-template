# feat-484: Invariant map and property tests

## State

In progress on `chore/feat-484-invariants-property-tests`.

## Context

Plan `docs/quality/code-quality-gaps.md`, stage 6: "P2. Карта інваріантів" (15–20 critical
invariants bound to symbols and test names, checked in `make check`) and "P2. Property-based
testing" (fast-check properties for pagination cursors, id/brand parsers, date windows,
serialization round-trips and permission monotonicity; found edge cases pinned by example tests).

## Baseline

`origin/dev` @ `5cfe5fe9`.

## Baseline check

`./init.sh` on `origin/dev` @ `5cfe5fe9`: green (backend 331 files / 4633 tests, frontend 160 / 2172,
landing 6 / 103, scripts 324).

## Changes

- `docs/quality/invariants.md`: the invariant map (20 rows), rendered from
  `scripts/invariants/map.mjs` by `pnpm invariants:render` (`scripts/invariants.mjs`).
- `scripts/invariants.test.mjs` (in `pnpm test:scripts`, so in `make check`): every file, exported
  symbol, test title and mutant id of the map exists; the doc matches the map; errors name the row.
- fast-check `4.11.1` (exact pin, devDependency of `shared` and `backend`; 5.0.x is a 3-day-old
  major, so the mature 4.x line), fixed seed 484, bounded `numRuns`:
    - shared: `access-properties.test.js`, `brand-properties.test.js`, `mfa-properties.test.js`;
    - backend: `keyset.property.spec.ts`, `session-page-cursor.property.spec.ts`,
      `session-record.property.spec.ts`, `session-age.property.spec.ts`, `ids.property.spec.ts`.
- `shared/access`: `roleHasPermission` / `isStaffRole` take an optional `catalog`
  (default `ROLE_DEFINITIONS`), so the monotonicity property runs the real check on generated catalogs.
- Edge case found by the generator: `encodeCursor(format, [])` made a cursor `decodeCursor` never
  reads. Now it throws; pinned by `keyset.spec.ts` "refuses to make a cursor without parts, which it
  could never read back". No list passed an empty key, so not reachable in production paths.
- `documentation/{,en/}reference/scripts.md`: the `invariants:render` script.

## Evidence of Completion

- `make check`: green. backend 336 files / 4649 tests, frontend 160 / 2172, landing 6 / 103,
  shared 192, scripts 334 (0 failed, 0 skipped). First run failed on a TS7022 in
  `keyset.property.spec.ts` (fixed, rerun green).
- Property tests timing: shared 15 properties in 0.25 s total (node --test); backend 15 properties
  in 0.33 s (5 files, each test 2–57 ms).
- `pnpm docs:build && pnpm docs:verify`: `verify-dist: all checks passed`.
- `make test-pg` / `make test-redis`: not run; no DB/Redis code changed (the map only names PG tests;
  their titles are checked textually).
- Mutants: none added (domain count stays 15, the bound of `scripts/mutants.test.mjs`); not rerun.

## Review fixes (code review of PR #1334)

- Merged `origin/dev` (merge commit); the map's symbols and tests still resolve, doc unchanged.
- The map test keeps a floor of 15 rows, no upper bound.
- `scripts/invariants.mjs` reads `.ts`/`.js`/`.mjs` with the TypeScript parser instead of text:
  exported names (`export type { }`, `export { a as b }` by the exported name, `export default`);
  `outer.member` only as a property/method/shorthand of the object literal bound to `outer`
  (through `as const` / `satisfies`), a class member or a property of the object a factory
  returns; test titles only as the first string argument of `it` / `test` (`.each`,
  `.concurrent`), never `.skip` / `.todo` / `.only` / `.fails` / `.skipIf` or inside a skipped
  `describe`. The gen-resource template tests are a marked special case (`template: true`).
- Unit tests for each false positive of the review. The map check over the tree takes ~135 ms
  (one parse per file).
- `make check` after the review fixes (with `origin/dev` merged): green. backend 340 files / 4709
  tests, frontend 160 / 2172, landing 6 / 103, shared 192, documentation 51, scripts 336 (0 failed,
  0 skipped).
