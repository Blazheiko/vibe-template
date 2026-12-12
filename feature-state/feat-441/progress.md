# feat-441 progress

Review follow-up of the backend app/vendor split (review of dev at 08fe2eb8): layering-spec gaps,
dead mocks in vendor specs, an ineffective ESLint block, stale docs.

## State

Implemented; narrow checks green. The full `make check` and the closing of the row are left to the
coordinator.

## Decisions

- **A1–A2.** `isAnswerLayer` takes `isModuleAnswerLayer`; `isDatabaseModule` covers
  `database/modules/*.ts`. Verified first: outside repositories only the module seeds
  (`app/modules/support/seed.ts`, `seed-prompts.ts`) and `scripts/` import module tables. The
  service rule now uses `isDatabaseModule` (the client, `schema.ts`, `relations.ts`, the module
  tables) instead of `db.ts`/`schema.ts` only; nothing in the tree breaks it.
- **A3.** One `transformerOffenders` for both places (the direct rule and `directRuleOffenders`):
  every `*-transformer.ts` of `app/` (`isTransformerFile`), no app service and no database module in
  any form (as before), no repository and no feature service at run time (a type of either stays
  allowed: no transformer imports a service today).
- **A4.** `moduleHelperOffenders`: a module file with no layer suffix reaches no database module and
  no repository. No real module helper reaches one (adapters, `ai-provider.ts`,
  `usage/usage-audit.ts`, `token-estimate.ts`, `prompt-purge-plan.ts`, `startup.ts`, `ports.ts`
  checked), so no shrinking list was needed. The seeds are classified by convention
  (`isModuleSeed`: `app/modules/<name>/seed.ts` and `seed-*.ts`, the `seed` slot entry and its data)
  and left out: without that exclusion the rule flags the real `seed.ts` (mutation-checked).
  `scripts/seed/**` is outside `app/` and outside these rules anyway. A module's `index.ts` is not a
  helper here (role `index`) and is not covered by this rule.
- Negative controls: one synthetic-edge test per rule (module jobs/routes → `db.ts` / module
  tables; service → module tables; feature/shared/module transformers → service, repository,
  tables, with allowed type imports; module helper/adapter → repository/tables, seed allowed).
  Each rule change was reverted in a scratch copy and the matching test failed. Module samples run
  under `HAS_SAMPLE_MODULES`.
- **B.** `extractTestImports` skips only `vi.mock(import('…'))`; any other call goes to
  `nonLiteral`. New case `vi.mock(resolveTarget(), …)` in `import-graph.spec.ts` (fails with the old
  condition). No real spec has such a call (git grep).
- **C.** The vendor block now ignores `define-raw-route.ts` / `define-ws-route.ts`; their block comes
  after it with the vendor lists (`VENDOR_LOGGER_IMPORT_PATH`, `VENDOR_RELATIVE_IMPORT_PATTERN`,
  node built-ins, test-support) and without `ROUTE_CONTRACT_IMPORT_PATHS`. `--print-config`:
  both files get 69 paths (node built-ins + `#logger`, no `define-*`), patterns test-support and
  `^\.\./`; any other vendor file keeps 71 paths with the route-helper ban. There are no
  vendor → app patterns in ESLint (that boundary is held by `layering.spec.ts`). The
  `no-conditional-expect` ignores list is sorted again (two entries were out of order).
- **D.** No file of `vendor/` imports `app/http/http-routes.ts` / `ws-routes.ts`; the two mocks were
  removed from 15 specs. `login-validation-throttle.spec.ts`: the dead throttle mock and the
  vacuous assertion removed, the test renamed to "answers 422 to an invalid login body without
  calling the handler" (file name kept to avoid churn next to feat-442). `VENDOR_SPECS_APP_DEPS`
  holds the 3 integration specs; `ROUTE_TABLES`, `SERVER_ON_NO_ROUTES` and the stale comments are
  gone. The negative test "a new link of a listed spec" now uses a still-listed spec
  (`upload-limits.transport.spec.ts`).
- **E.** The two deleted barrels left `coverage.exclude`.
- **F.** Docs fixed in both locales: services (structure table rewritten by owner folder, imports
  line), repositories (mock the repository's own module), adding-a-feature (`app/http`),
  controllers (typo, two bullets for `app/shared/errors` / `app/shared/http`), transformers,
  backend README (box, services, repositories, transformers), ADR 0006 (dated note, decision
  unchanged). Also, because the rules changed: `architecture.md` (uk + en: the service, transformer,
  helper rules; the vendor-spec exceptions line) and the rules section of the `backend-feature`
  skill. The leftover grep only shows `architecture.md` line 68 ("moved from `app/services`"),
  explicitly historical, kept.
- **G.** Five follow-up bullets under "Подальші роботи" of `docs/plan/backend-app-vendor-split-tasks.md`.

## Narrow checks run

- `npx tsc --noEmit -p packages/backend/tsconfig.json`: clean.
- `npx eslint` on every changed `.ts` file: 0 errors (`eslint.config.ts` itself is ignored by the
  config).
- `npx vitest run src/architecture` + the 16 touched vendor specs: 18 files, 224 tests passed.
- `npx prettier --check` on every changed file: clean.
- `node --test documentation/scripts/verify/code-links.test.mjs`: 7 passed.
- Not run (left to the coordinator): `make check`, `pnpm docs:build && pnpm docs:verify`,
  `make test-pg` / `make test-redis` (no Redis/PG spec changed).

## Evidence of Completion (coordinator)

- Merged with origin/dev after feat-442 (#1268); no conflict.
- `make check` on the merged branch: exit 0 (backend 4373, frontend 2052, landing 103, shared 171,
  documentation 41, scripts 248).
- `make test-redis`: 25 files, 257 passed, 0 skipped. `make test-pg`: 79 files, 739 passed, 0 skipped.
- `pnpm docs:build && pnpm docs:verify`: passed.
- Profile `base`: the first run (841be222) failed two new negative controls that name files and
  tables of the push and ai modules. Fixed in 5122be75 (`runIf` on those modules); from 5122be75
  `make check` exit 0 (backend 3697 / 19 skipped). Database seeded, backend started, golden path:
  anonymous 401, user login 200, `GET notifications` 200, `GET admin/users` 403. The template run
  covers `full` (every module).
