# feat-313 — TS: baseline compiler and linter flags

Spec: `docs/plan/typescript-hardening-spec.md` (stage 1).

## State

Done, ready for review.

## Changes

- `tsconfig.base.json` (shared, backend): `noImplicitOverride`, `noFallthroughCasesInSwitch`,
  `noUncheckedSideEffectImports`, `allowUnreachableCode: false`, `allowUnusedLabels: false`.
- backend: `override readonly name` in the 8 `HttpError` subclasses (the only `noImplicitOverride`
  diagnostics); the other four flags gave 0 diagnostics in shared and backend.
- landing: the five strict flags in `tsconfig.app.json` (and so in `tsconfig.vitest.json`, which
  extends it) and in `tsconfig.node.json`, which ESLint uses for `build/**`. One diagnostic outside
  `src/` that the analysis did not cover: the `<loc>` capture group in `build/verify-dist.ts`.
- ESLint (root, frontend, landing, api-playground):
  `linterOptions.reportUnusedDisableDirectives: 'error'`. No unused directive found.

## Notes

- The analysis claimed the `eslint-disable` in `shared/src/notifications/catalog.ts` names a
  non-existent rule. Wrong: `@typescript-eslint/no-generated-empty-object-type` exists in the
  installed typescript-eslint, and the directive suppresses a real report (checked by renaming it:
  the rule fires). Left unchanged.

## Evidence of Completion

- `make check` green locally: shared build, Makefile/compose checks, format, typecheck, lint
  (0 errors; 3 pre-existing Playwright warnings in frontend e2e), bundle graph, cold start, tests
  (backend 4001, frontend 1859, landing 103, api-playground 115 passed).
- No runtime behaviour change (config flags and `override` modifiers only), so no e2e scope.
