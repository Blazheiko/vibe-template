# feat-418 — Layering spec into src/architecture, import-graph collector split

Plan: docs/plan/backend-app-root-specs.md, "Крок A: `layering.spec.ts` → `src/architecture/` (feat-418)".

## State

- Implemented 2026-12-11 on `refactor/feat-418-architecture-specs` from origin/dev b825bdb3; status `review`.
- `packages/backend/src/app/layering.spec.ts` → `src/architecture/layering.spec.ts` (`git mv`); `packageRoot`
  (`new URL('../../', import.meta.url)`) still resolves to `packages/backend/` (two levels from
  `src/architecture/`, checked: the specs read the tsconfig and the manifests from it and pass).
- `src/architecture/import-graph.ts` (no vitest): edge and binding types, the ts.Program, `resolveImport`, the AST
  extraction, `collectImports`, `resolveFrom`, `extractFromText`, `MODULES_DIR`. The manifests stay in
  `layering.spec.ts`: `JSON.parse(...) as ModuleManifest` is banned outside tests by ESLint.
- `src/architecture/import-graph.spec.ts`: the three source-text tests of the collector (the export-relay
  fixture that used `offendersOf`, the import-forms fixture with `import(path)`, the name handed out again).
  The relay fixture now reads the export edges of the text directly (the same assertions; for the file
  `database/transaction.ts` that equals what `helperExportOffenders` returned); `layering.spec.ts` keeps the
  rule `the database helpers re-export nothing`. Its `HAS_SAMPLE_MODULES` checks `modules/{ai,support}/module.json`.
- `architecture/` left out of the graph (`isTestFile`, next to `test-support/`), of `coverage.exclude`
  (`vitest.config.ts`) and of the build (`tsconfig.build.json`). Vitest's default `include` and the backend
  tsconfig (`src/**/*`) and ESLint (`packages/backend/src/**/*.ts`) cover the folder; `import-graph.ts` is
  linted as production code (one `: void` return type added).
- Docs (uk + en): links in backend/{architecture,adding-a-feature,controllers,modules,repositories},
  guide/{first-endpoint,how-backend-works}, index; architecture.md also names `src/architecture/**` as left
  out and links `import-graph.ts` / `import-graph.spec.ts`; backend/index.md lists the folder; testing.md the
  coverage exclusion. Skills name only `layering.spec.ts`: unchanged.
- No layering rule changed.

## Evidence of Completion

- Test count: before `vitest run src/app/layering.spec.ts` (origin/dev) 1 file, 40 tests; after
  `vitest run src/architecture` 2 files, 40 tests (layering.spec 37 + import-graph.spec 3).
- Negative control: `import type { NotificationRow } from './notification-repository.js'` appended to
  `app/features/notifications/notification-controller.ts` → layering.spec red (4 failed: controllers do not
  import repositories, names a controller that opens a transaction, layer order inside a feature, names a
  layer importing a layer above); reverted → 40 passed.
- `make check` exit 0: backend 4289, frontend 2061, shared 171, api-playground 129, landing 103, scripts 240,
  documentation 34; migration drift clean (same counts as the baseline).
- `pnpm docs:build && pnpm docs:verify`: passed.
- `pnpm --filter backend build` on a clean `dist/`: no `dist/architecture/`, no import-graph or layering output.
- Not run: e2e, test-pg, test-redis (no runtime change); the coverage run (`--coverage`, CI release only).

## Review fixes (PR #1239)

- ESLint `TEST_SUPPORT_IMPORT_PATTERN` (`eslint.config.ts`) now matches `(^|/)(test-support|architecture)(/|$)`
  in every backend `no-restricted-imports` block that uses it, so production code cannot import
  `src/architecture/` (the scanner leaves that folder out). Probe: `import { srcDir } from
'../../../architecture/import-graph.js'` in `notification-controller.ts` → eslint error
  `no-restricted-imports`; reverted. No documentation page describes this pattern.
- `layering.spec.ts`: negative control `names a database helper that hands out the client` next to the rule
  `the database helpers re-export nothing` (`helperExportOffenders` on `extractFromText` of
  `import { db } … / export { db }` → `database/transaction.ts -> ./db.js`). The form matrix stays in
  `import-graph.spec.ts`.
- `import-graph.spec.ts`: comment that its `HAS_SAMPLE_MODULES` mirrors the manifest-based gate of
  `layering.spec.ts` (manifest name = folder name, `scripts/modules.mjs`).
- Narrow checks: `vitest run src/architecture` 2 files, 41 tests (layering 38 + import-graph 3); backend
  `pnpm typecheck` clean; eslint on `src/architecture`, the controller, `src/test-support`, `src/vendor/utils`
  clean; prettier --check clean.
- `make check` exit 0 on 964aa19f: backend 4290, frontend 2061, shared 171, api-playground 129, landing 103,
  scripts 240, documentation 34; migration drift clean.

## Review fixes, round 2 (PR #1239)

- A dynamic `import()` passed both guards: `no-restricted-imports` sees static imports only, and the scanner
  checked only that an `import()` takes a literal. `layering.spec.ts` gains the rule `shipped code imports
nothing from src/test-support or src/architecture`: any edge (static, type-only, re-export, `import()`) from a
  scanned file whose resolved target is under either folder. The collector records such edges: the folders
  are left out as importers, not as targets.
- Negative control `names a shipped file that reaches src/test-support or src/architecture` (extractFromText on
  a feature controller): a static import of test-support, a type-only import and a re-export of architecture,
  and an `import()` of architecture are each named.
- ESLint: `ImportExpression[source.value=/(^|\/)(test-support|architecture)(\/|$)/]` in the backend
  `no-restricted-syntax` block (the Redis expiry block, same scope: backend non-test files), with the message of
  `TEST_SUPPORT_IMPORT_PATTERN`.
- Probe: `export const _probe = async (): Promise<unknown> => import('../../../architecture/import-graph.js')` in
  `notification-controller.ts` → layering.spec red (1 failed: the new rule names
  `notification-controller.ts -> ../../../architecture/import-graph.js`) and eslint `no-restricted-syntax`
  error; reverted → 43 passed.
- Narrow checks: `vitest run src/architecture` 2 files, 43 tests (layering 40 + import-graph 3); backend
  `pnpm typecheck` clean; eslint on `src/architecture`, `src/test-support`, `src/vendor/utils`,
  `app/features/notifications` clean; prettier --check clean.
- `make check` for this commit: pending (run by the coordinator).
