# feat-482: Guard TypeScript flags and ESLint rules

## State

Implemented on `chore/feat-482-tsconfig-eslint-guard`; PR to `dev` open for review (not merged,
`make feature-finish` not run).

## Context

Plan `docs/quality/code-quality-gaps.md`, section "P1. Захист TypeScript і ESLint": enable the
missing strict flags in frontend and landing where feasible (exceptions with reasons otherwise),
`scripts/tsconfig-flags.test.mjs` checks the effective `compilerOptions` of every tsconfig, an
ESLint guard checks key rules stay `error` per layer.

## Baseline

`origin/dev` @ `c307251a`: `./init.sh` green (backend 4633, frontend 2172, landing 103 tests,
scripts 311).

## Flags measured (errors with the flag on, unique file:line:col)

- `exactOptionalPropertyTypes`: frontend 31 (fixed, enabled), landing 0 (enabled).
- `noImplicitOverride`: frontend 0, landing 0 (enabled).
- `noUncheckedSideEffectImports`: frontend 0, landing 0 (enabled).
- `noPropertyAccessFromIndexSignature`: landing 9 (fixed, enabled); frontend 193 in all
  configs: node, sw and the five e2e configs fixed (36) and enabled; `tsconfig.app.json` and
  `tsconfig.vitest.json` stay off as a recorded exception, 157 errors in 30 files.

The frontend exception (`tsconfig.app.json`, `tsconfig.vitest.json`): Vue's untyped `$slots.x` in
templates, `import.meta.env`, the `Record<string, unknown>` payload guards; follow-up feature
(typed slots via `defineSlots`, bracket access).

ESLint findings: in frontend and landing `@vue/eslint-config-typescript` turned five
`no-unsafe-*` rules off (`allowComponentTypeUnsafety`, default true). Landing: 1 report with it
off → set to false, one justified `eslint-disable` (`createSSRApp(App)`); landing also gains
`strict-boolean-expressions` (1 report, fixed). Frontend: 196 `no-unsafe-*` reports in 50 files,
168 `strict-boolean-expressions` reports in 51 files → recorded as relaxed in the guard, follow-up.

## Files

- `scripts/tsconfig-flags.test.mjs` (5 tests), `scripts/eslint-guard.test.mjs` (3 tests, 14
  layers, ~2 s), both run by `pnpm test:scripts`.
- tsconfigs of frontend, landing and `scripts/eslint-rules/fixtures`; `packages/landing/eslint.config.ts`.
- Code fixed for the flags: frontend `src` (UI primitives' redundant `undefined` defaults, forms,
  error normalizers, service worker, Sentry queue, tests), Playwright and Vite configs, e2e specs;
  landing `build/urls.ts`, `playwright.config.ts`, `src/entry-server.ts`.
- `documentation/{,en/}reference/toolchain.md`.

## Evidence of Completion

- Weakening demonstration (`noImplicitOverride: false` in `packages/landing/tsconfig.app.json`,
  `no-explicit-any: 'warn'` in the root `eslint.config.ts`, then reverted):

```
✖ the key ESLint rules are error in every layer
  backend vendor (packages/backend/src/vendor/routing/assemble-route.ts): @typescript-eslint/no-explicit-any is warn, expected error (key rule; fix the code, do not weaken the rule)
  backend app (packages/backend/src/app/http/csrf-guard.ts): @typescript-eslint/no-explicit-any is warn, expected error (...)
  shared (packages/shared/src/enums/languages.ts): @typescript-eslint/no-explicit-any is warn, expected error (...)
  documentation (root TS) (documentation/.vitepress/sidebar.ts): @typescript-eslint/no-explicit-any is warn, expected error (...)
✖ compiling tsconfigs carry the required flags
  packages/landing/tsconfig.app.json: compilerOptions.noImplicitOverride is false, expected true (required flag; ...)
  packages/landing/tsconfig.vitest.json: compilerOptions.noImplicitOverride is false, expected true (required flag; ...)
```

- `make check` (code at `6c298646`, under the shared lock): exit 0; backend 4633, frontend 2172,
  landing 103 tests, `test:scripts` 319 (311 + 8 new), typecheck and lint clean.
- `pnpm --filter frontend test:e2e`: 279 passed (53.6 s), exit 0.
- `make test-e2e-landing`: 36 passed, exit 0.
- `pnpm docs:build && pnpm docs:verify`: `verify-dist: all checks passed`.
- Golden path: the UI changes are type-level or equivalent rewrites (props without explicit
  `undefined` defaults, optional keys left out instead of set to `undefined`); covered by the unit
  suites and the e2e run above. Not checked by hand in a browser.
- Not run: `make test-pg` / `make test-redis` (no backend code changed); the live, CSP, security
  and stale-build Playwright suites (only their tsconfigs and env reads changed; typechecked).

### Review fix (load-order leak of `configureVueProject`)

`configureVueProject` keeps its options in module state shared by the landing and frontend
configs (one `@vue/eslint-config-typescript` 14.9.0 instance) and overwrites only the keys it is
given, so landing's `allowComponentTypeUnsafety: false` leaked into frontend when one process
loaded landing first. Both configs now set every key it stores (`rootDir`,
`allowComponentTypeUnsafety`, `tsSyntaxInTemplates`, `scriptLangs`); `eslint-guard` resolves the
landing layers before the frontend ones, so a leak shows as a stale frontend relaxation.

- Before the fix, with landing resolved first: `eslint-guard` fails with "frontend .ts
  (packages/frontend/src/utils/base-api.ts): @typescript-eslint/no-unsafe-argument is error, but
  the layer still lists it as relaxed" (and the other four, for each frontend layer).
- `pnpm exec eslint packages/landing/src/App.vue packages/frontend/src/App.vue` (one process,
  landing first): 1 `no-unsafe-*` report on frontend before the fix, 0 after.
- `make check` after the fix (code at `18cb452a`, under the shared lock): exit 0; backend 4633,
  frontend 2172, landing 103, `test:scripts` 319.
