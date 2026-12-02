# feat-331 — progress

Scope: the feat-331 entry of `feature_list.json` (review fixes of TypeScript hardening stage 2,
feat-321…330). Branch `fix/feat-331-stage-2-review-fixes` from `origin/dev` @ `e83dd69f`.

## State

Complete and verified locally; PG / Redis suites pending (coordinator). Then ready for `review`.

## What changed

1. **`no-brand-cast` `brandPredicate` compares brand ids.** New `collectBrandIds` walks a type the
   way `isBranded` / `hasBrandInFields` do (union and intersection members, type parameter
   constraints, type arguments, index signatures, fields down to `MAX_FIELD_DEPTH`) and reads the
   `Id` of each `[T, Id]` brand tuple (a literal by value). A predicate outside a constructor
   module is reported when its target has an id the parameter lacks: `(v: RawToken): v is
TokenHash` and `(v: { id: EntityId; email: string }): v is { id: EntityId; email:
NormalizedEmail }` are reported; `(v: UserId | null): v is UserId`, a record already carrying
   every target brand and `<T extends UserId | null>(v: T): v is T & UserId` stay allowed.
2. **`checkDirectives`** splits the reason with `/\s-{2,}(?:\s|$)/u`, so a bare trailing `--` is
   `missingReason`. Tested through a `Linter` run filtered to the rule's own messages: ESLint
   itself also reports that directive (unknown rule `no-brand-cast --`), which RuleTester rejects
   as a message of another rule.
3. **api-playground `api-settings.ts`:** `isRecord` (object, not null, not an array) for
   `readObject` and the stored `globalHeaders`.
4. **`no-floating-result` `isResult`:** intersections (any member) and type parameters (base
   constraint), with a `seen` set against cycles.
5. **`frontend/eslint.config.ts`:** `local/no-brand-cast` on `**/*.{ts,mts,tsx,vue}` (root-level
   `vite.*.ts`, Playwright configs) except `src/**/__tests__/**`, `e2e/**`, `e2e-*/**`. The
   template-only `vue/no-restricted-syntax` (no `as` in a `<template>`) is a separate block on
   `src/**/*.vue` (on `.ts` it never applied).
6. **`layering.spec.ts`:** the barrel test counts only runtime exports (`!edge.typeOnly`). That
   revealed `auth/token-repository.ts` (the factory of the four token repositories; the barrel
   exports only `ITokenRepository`): kept as an explicit, self-checking exception
   (`BARREL_TYPE_ONLY_MODULES`, fails when stale). `src/test-support/**` is left out of `files` and
   the cycle graph by `isTestFile`, matching `tsconfig.build.json`, with a comment.
7. **`tsconfig.build.json`:** `tsBuildInfoFile` → `./node_modules/.tmp/tsconfig.build.tsbuildinfo`;
   backend `clean` → `rm -rf dist node_modules/.tmp` (README, `reference/scripts.md` both locales).
   Measured: a fresh build leaves no `.tsbuildinfo` in `dist` (before: `dist/build.tsbuildinfo`);
   a no-op rebuild is "up to date" (0.5 s); with `dist/` deleted and the buildinfo kept, `tsc
--build` reports "out of date because output file 'dist/index.js' does not exist" and emits all
   792 files (same as a clean build); one deleted output (`dist/app/repositories/index.js`) is
   rebuilt too; a touched source rebuilds. No extra handling needed.
8. **Docs:** ADR 0007 (brand ids in predicates), `backend/architecture.md` both locales (runtime
   exports, the token-repository exception, `src/test-support/**` excluded).

## Red first

1. `no-brand-cast.test.mjs`, the three new `brandPredicate` cases (`isHash`, `hasEmail`,
   `toUser`): `AssertionError [ERR_ASSERTION]: Should have 1 error but had 0: []`.
2. Bare `--`: `Expected values to be strictly deep-equal: + [] - [ 'missingReason' ]`.
3. `api-settings.spec.ts` "reads stored header values given as an array as no headers":
   `AssertionError: expected { '0': 'foo', '1': 'bar' } to deeply equal {}`. (The top-level array
   case passed before the fix: an array has no `globalHeaders` / `pathPrefix` key; kept as a
   guard.)
4. `no-floating-result.test.mjs` (constrained type parameter, intersection, parameter constrained
   to `AppResult | undefined`): `Should have 1 error but had 0: []` (×3).
5. Probe `export const probe = JSON as unknown as string` appended to `frontend/vite.targets.ts`:
   `eslint vite.targets.ts` exit 0 before; after: `10:22 error 'as unknown as string' turns off
the type check of the cast … local/no-brand-cast`, exit 1. Probe reverted.
6. Probe: barrel line 1 as `export type { userRepository } from …`: `Tests 10 passed (10)` before;
   after: `× every repository module is exported by the barrel` with
   `"app/repositories/user/user-repository.ts"`. Probe reverted.
7. `find dist -name '*.tsbuildinfo'` → `dist/build.tsbuildinfo` before, nothing after.

## New lint findings

None. Root `eslint .` (backend, shared, scripts), `frontend`, `landing`, `api-playground`: 0
errors with the stricter predicate rule, the wider frontend scope and the new
`no-floating-result` cases (3 pre-existing Playwright warnings in frontend e2e).

## Evidence of Completion

- **`make check`** (2026-12-02): exit 0. lint 0 errors (3 pre-existing frontend
  warnings); `check-bundle-graph: 845 modules`; `/login max 131.2 KB (uk), budget 133.8 KB`;
  backend `Test Files 275 passed (275)`, `Tests 4130 passed (4130)`; frontend `131 / 1871`; landing
  `6 / 103`; api-playground `11 / 122`; shared `tests 168, fail 0`; scripts `tests 133, pass 133,
fail 0`.
- **`pnpm docs:build && pnpm docs:verify`**: build exit 0, `verify-dist: all checks passed`.
- **`make test-pg`**: coordinator.
- **`make test-redis`**: coordinator.
- **Golden path:** no app behaviour change besides api-playground ignoring a stored array (unit
  tests above); the backend build/clean flow measured by hand (item 7).

## Notes for Next Session

- Not in scope, noticed: `shared/tsconfig.json` and backend `tsconfig.json` still put their
  buildinfo in `dist/` (`dist/.tsbuildinfo`); shared `dist` is copied into the image too.
