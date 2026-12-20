---
sidebar:
    group: reference
    order: 30
---

# Toolchain

This page collects tool versions, the places where they are pinned, and the compiler, linter and formatter settings. Short update rules are given in the Toolchain Notes section of [`AGENTS.md`](https://github.com/Blazheiko/vibe-template/blob/main/AGENTS.md).

## Versions

| Tool                            | Version                                    | Where it is pinned                                                                                                                                                                                                                                                                                                              |
| ------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node.js                         | `^24.22.2` (engines), `24.22.2` (`.nvmrc`) | [`package.json`](https://github.com/Blazheiko/vibe-template/blob/main/package.json) `engines.node`, [`.nvmrc`](https://github.com/Blazheiko/vibe-template/blob/main/.nvmrc)                                                                                                                                                     |
| pnpm                            | `>=9.0.0` (engines), `pnpm@9.15.0`         | `engines.pnpm` and `packageManager` in [`package.json`](https://github.com/Blazheiko/vibe-template/blob/main/package.json)                                                                                                                                                                                                      |
| TypeScript                      | `6.0.3` (exact)                            | root, [`backend`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/package.json), [`frontend`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/package.json), [`documentation`](https://github.com/Blazheiko/vibe-template/blob/main/documentation/package.json) and other packages |
| ESLint                          | `^10.14.0`                                 | [`package.json`](https://github.com/Blazheiko/vibe-template/blob/main/package.json)                                                                                                                                                                                                                                             |
| typescript-eslint               | `^8.72.1`                                  | [`package.json`](https://github.com/Blazheiko/vibe-template/blob/main/package.json) + `pnpm.overrides`                                                                                                                                                                                                                          |
| Prettier                        | `^3.9.10`                                  | [`package.json`](https://github.com/Blazheiko/vibe-template/blob/main/package.json)                                                                                                                                                                                                                                             |
| drizzle-orm / drizzle-kit       | `1.0.0-rc.5` (exact)                       | [`packages/backend/package.json`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/package.json)                                                                                                                                                                                                           |
| Vitest                          | `^5.0.5`                                   | [`backend`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/package.json), [`frontend`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/package.json)                                                                                                                              |
| Playwright (`@playwright/test`) | `^1.64.1`                                  | [`packages/frontend/package.json`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/package.json)                                                                                                                                                                                                         |
| Vue / Vite                      | `^3.5.44` / `^8.4.4`                       | [`frontend`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/package.json)                                                                                                                                                                                                                               |
| VitePress                       | `1.6.4` (exact)                            | [`documentation/package.json`](https://github.com/Blazheiko/vibe-template/blob/main/documentation/package.json)                                                                                                                                                                                                                 |

::: warning
`engines.node` allows any `24.x` starting from `24.22.2`, while `.nvmrc` specifies exactly `24.22.2`: CI installs this version, so the minimum allowed version and the CI version match. The [`Dockerfile`](https://github.com/Blazheiko/vibe-template/blob/main/Dockerfile) installs the same version (`ARG NODE_VERSION`) in both stages and fails if `node -v` differs. Update `.nvmrc`, `engines` and `NODE_VERSION` together.
:::

## uWebSockets.js

`uWebSockets.js` is installed from GitHub by tag (`github:uNetworking/uWebSockets.js#v20.72.0` in `packages/backend/package.json`); it is not in the npm registry. The wrapper's release number and the version of the uWebSockets C++ core differ: `v20.72.0` contains the core `v20.81.0`. The package carries prebuilt binaries for several Node ABIs (`uws_<platform>_<arch>_<abi>.node`); Node 24 is ABI 137. There are no patches: the ESM entry point that the `v20.71.0` patch fixed ([#1356](https://github.com/uNetworking/uWebSockets.js/issues/1356)) is fixed in `v20.72.0`.

After upgrading the package, clear the vitest cache: `pnpm --filter backend exec vitest --clearCache`. Its module cache (`node_modules/.vitest-cache`) remembers the path to the old version, and pnpm keeps that version in `node_modules/.pnpm`, so local tests can pass on the old binary. CI does not keep this cache.

## `pnpm.overrides`

The root [`package.json`](https://github.com/Blazheiko/vibe-template/blob/main/package.json) forces `@typescript-eslint/utils`, `typescript-estree`, `project-service` and `tsconfig-utils` to `^8.72.1`. This keeps transitive dependencies on a line compatible with TypeScript 6. According to the `AGENTS.md` rule, these overrides are updated together with `typescript-eslint`.

The other entries are security floors for transitive dependencies (`vite` inside VitePress, `semver`, `minimatch`, `glob`, `ws`, `hono` and others). The reason and review date of each entry sit next to it, in the `//pnpm.overrides` field of the same [`package.json`](https://github.com/Blazheiko/vibe-template/blob/main/package.json); a new override is added together with such a note.

## TypeScript

The shared base lives in [`tsconfig.base.json`](https://github.com/Blazheiko/vibe-template/blob/main/tsconfig.base.json): `target`/`lib` `ES2022`, `module` and `moduleResolution` `NodeNext`. In addition to `strict: true`, these are enabled:

- `noUncheckedIndexedAccess`: index access returns `T | undefined`;
- `exactOptionalPropertyTypes`: an optional field cannot be explicitly assigned `undefined`;
- `noPropertyAccessFromIndexSignature`: an index signature is read only as `obj["key"]` (that is why `process.env` is read as `env['LOG_LEVEL']` in [`config/logging.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/logging.ts); most config modules read variables through `createEnvReader`, for example `reader.bool('CSRF_ENFORCE', true)` in [`config/csrf.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/csrf.ts));
- `noImplicitReturns`, `noUnusedLocals`, `noUnusedParameters`;
- `isolatedModules` and `verbatimModuleSyntax`: type-only imports must be `import type`.

Frontend and landing build on `@vue/tsconfig` and `@tsconfig/node24` and turn the same flags on in their `tsconfig*.json`. The one recorded exception: `noPropertyAccessFromIndexSignature` is off in `packages/frontend/tsconfig.app.json` and `tsconfig.vitest.json` (157 TS4111 errors in 30 files: Vue `$slots` in templates, `import.meta.env`, payload guards). `skipLibCheck` is on everywhere: dependency declarations are not checked.

The test [`scripts/tsconfig-flags.test.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/tsconfig-flags.test.mjs) (part of `pnpm test:scripts`, so of `make check`) finds every `tsconfig*.json` of the repository, reads its effective `compilerOptions` through the TypeScript API (following `extends`) and checks the required flags. A new tsconfig missing from the test's list, a flag that is off without an exception, and an exception whose flag is already on fail the test; the message names the file, the flag and the expected value.

The backend path aliases in [`packages/backend/tsconfig.json`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/tsconfig.json) (`#app/*`, `#config/*`, `#vendor/*`, `#database/*`, `#drizzle/*`, `#logger`) use relative paths like `./src/app/*`, **without `baseUrl`**. `baseUrl` is deprecated in TypeScript 6 and will stop working in TypeScript 7, so it must not be reintroduced.

## ESLint

The flat config [`eslint.config.ts`](https://github.com/Blazheiko/vibe-template/blob/main/eslint.config.ts) is assembled via `tseslint.config(...)`:

- base: `eslint.configs.recommended`, `tseslint.configs.strictTypeChecked`, `stylisticTypeChecked`, type-aware mode via `projectService`;
- globally as `error`: `explicit-function-return-type`, `explicit-module-boundary-types`, `no-explicit-any`, the `no-unsafe-*` family, `no-unsafe-type-assertion` (see [Unsafe assertion ratchet](#unsafe-assertion-ratchet)), `strict-boolean-expressions` (without `allowString`/`allowNumber`/`allowNullableObject`), `switch-exhaustiveness-check`, `consistent-type-imports` (inline type imports), `consistent-type-exports`, `no-unused-vars` ignoring `^_`;
- the backend is checked with the full profile. For backend tests (`*.spec.ts`, `*.test.ts`, `src/test-support`) only `explicit-function-return-type`, `no-explicit-any`, `no-empty-function`, `require-await`, `no-non-null-assertion`, `no-dynamic-delete` and (for `*.spec.ts` / `*.test.ts`) the `no-unsafe-*` family are disabled — mocks and fixtures; the reason for each is a comment in the config. Isolated exceptions in code are marked with `eslint-disable` and an explanation;
- `packages/frontend` has its own `eslint.config.ts`. ESLint 10 uses the nearest config for each file, so the root config does not check its files (both `.ts` and `.vue`) — even during the root `eslint .`;
- frontend: `vueTsConfigs.strictTypeChecked` + `stylisticTypeChecked` for `.ts` and `.vue`; `configureVueProject({ rootDir })` binds the `.vue` lookup to the package so that a root run sees the same files. Relaxed with an explanation in the config: `restrict-template-expressions` allows numbers, `prefer-nullish-coalescing` does not touch strings (`||` deliberately treats `''` as a missing value); in tests `no-empty-function` and `no-non-null-assertion` are disabled. The root's project rules (`explicit-function-return-type`, `strict-boolean-expressions`, etc.) do not apply to the frontend;
- `@vue/eslint-config-typescript` by default (`allowComponentTypeUnsafety`) turns five `no-unsafe-*` rules off for `.ts` and `.vue`: typescript-eslint sees a `.vue` component without its type. The frontend keeps that (196 reports in 50 files with them on); the landing sets `allowComponentTypeUnsafety: false` and also has `strict-boolean-expressions` with the root's options;
- the test [`scripts/eslint-guard.test.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/eslint-guard.test.mjs) (in `pnpm test:scripts`) reads through `ESLint.calculateConfigForFile` the config ESLint assembles for a representative file of each layer (backend vendor and app, backend tests, `shared`, documentation, frontend `.ts` / `.vue` / tests / e2e, landing, scripts) and checks that `no-explicit-any`, `no-unsafe-*`, `strict-boolean-expressions`, `switch-exhaustiveness-check`, `local/no-brand-cast`, `json-boundary/no-parse-cast`, `no-unsafe-type-assertion` and `linterOptions.reportUnusedDisableDirectives` are at `error`. A layer that relaxes a rule on purpose lists it with the reason; an entry whose rule is already `error` fails the test too;
- the root `pnpm lint` runs only `eslint .`: it already checks the frontend and landing files with their nearest config. A package's `lint` and `lint:check` stay for a separate run, e.g. `pnpm --filter frontend lint:check`, and the root `lint` does not call them; they move to the root (`cd ../.. && eslint packages/frontend`) because the paths in `eslint-suppressions.json` are relative to the root.

::: info
The root's full profile (with its project rules) applies to `packages/shared`, the backend and root files. The frontend has `strictTypeChecked` + `stylisticTypeChecked` without the root's project rules.
:::

### Unsafe assertion ratchet

`@typescript-eslint/no-unsafe-type-assertion` catches an `as` that narrows a type (`unknown` or a wider type to a narrower one): the compiler takes it on trust. The rule is `error` in the production code of the backend, `shared`, frontend, landing and the documentation config. Relaxed on purpose, with the reason in the config and in `eslint-guard`: tests (`*.spec.ts`, `*.test.ts`, `__tests__`, e2e) and `src/test-support` narrow the fixtures and partial fakes they have just built; the ADR 0007 brand constructor modules ([`shared/src/brand`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/brand/index.ts), `shared/src/brands`, `app/shared/domain`, `database/ids.ts`) make a branded value precisely with `as Brand`.

The reports that existed when the rule was enabled are recorded in [`eslint-suppressions.json`](https://github.com/Blazheiko/vibe-template/blob/main/eslint-suppressions.json), ESLint's own suppressions file (since 9.24), with a count per file. Every `eslint` run from the root reads it, so there is no separate pass: the check runs inside `pnpm lint` (`make check`, check-fast). It fails in three cases:

- a new report in a file that is not listed: ESLint shows it as an ordinary error;
- the count of a file grew: ESLint shows every report of the rule in that file;
- an entry is stale (fewer reports or none left): ESLint exits with code 2 and `There are suppressions left that do not occur anymore`.

ESLint does not see an entry for a file that is gone or that it ignores, and it would accept any rule. `scripts/eslint-guard.test.mjs` checks that: the file holds only `no-unsafe-type-assertion`, every path exists and is linted, every count is at least 1. Prettier skips the file (`.prettierignore`): ESLint writes it with a two-space indent.

How to shrink it:

1. Remove the assertion: parse external data (a DB row, Redis JSON, a Lua script reply or a third-party answer) with an ArkType schema (`schema(value)` checked with `instanceof type.errors`, or `schema.assert(value)`); fix the rest with types.
2. If the assertion is justified, keep it with `// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- <reason>`. A directive without a reason after `--` is an error of `local/disable-reason` ([`scripts/eslint-rules/disable-reason.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/eslint-rules/disable-reason.mjs)), which the editor shows at once. A bare block `/* eslint-disable */` would turn that rule off too, so the guarantee is a separate check (see below).
3. Update the count: `pnpm exec eslint . --prune-suppressions` (on a full run), check `git diff eslint-suppressions.json` and commit it with the code change. A count left unreduced fails `pnpm lint`.

No entries are added: `--suppress-all` and `--suppress-rule` were needed once. The editor does not read the suppressions file, so in the listed files it shows those reports as errors.

### Disable directives

Every `eslint-disable`, `eslint-disable-line` and `eslint-disable-next-line` names its rules and says why after `--`: `// eslint-disable-next-line no-control-regex -- HTAB is allowed in a header value`. A directive without a rule list (it turns off every rule, `local/disable-reason` included) and an inline config comment (`/* eslint no-console: off */`) are banned; rules are set in `eslint.config.ts`. `eslint-enable` needs no reason. The check is in [`scripts/eslint-guard.test.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/eslint-guard.test.mjs) (`pnpm test:scripts`, part of `make check`) and does not depend on ESLint's own directive handling: it lists the files `eslint .` lints (`git ls-files`, minus what the ESLint configs ignore), reads their comments with the TypeScript parser (a `.vue` file: its `<script>` blocks and the HTML comments of its template) and names the file and line of each offending comment.

## Prettier

- One root [`.prettierrc.json`](https://github.com/Blazheiko/vibe-template/blob/main/.prettierrc.json) for all packages: `tabWidth: 4`, `singleQuote: true`, `semi: false`, `printWidth: 100` — the style from `AGENTS.md`. There are no package-level configs.
- [`.prettierignore`](https://github.com/Blazheiko/vibe-template/blob/main/.prettierignore): `node_modules`, `dist`, `coverage`, Playwright reports, Drizzle migrations, the VitePress cache and dist, `pnpm-lock.yaml`, `graphify-out`.
- The root `pnpm format` / `pnpm format:check` process `**/*.{ts,tsx,js,mjs,vue,json,md,css}` — including the frontend `.vue` files, the `.js`/`.mjs` of the documentation scripts and shared tests, and CSS; CI checks all of this through `format:check`. The package-level `format` in the frontend formats only `src/`: to format the whole repository, run the root `pnpm format`.
- The mass-formatting commits are recorded in [`.git-blame-ignore-revs`](https://github.com/Blazheiko/vibe-template/blob/main/.git-blame-ignore-revs). To make `git blame` skip it: `git config blame.ignoreRevsFile .git-blame-ignore-revs`.

## Drizzle

`drizzle-orm` and `drizzle-kit` are pinned to the release candidate `1.0.0-rc.5` because there is no stable 1.0 yet. They are updated together, to the same exact version, and once `1.0.0` is released they move to it. Relations are described via Relational Queries v2 (`defineRelations` in [`relations.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/relations.ts)). Migrations are stored in the 1.0 "folder per migration" format. More in the [Database](/en/backend/database) section.

## Tests and documentation

- Vitest is used for backend and frontend unit tests, Playwright for frontend e2e (`pnpm --filter frontend test:e2e`). The `shared` package is tested with Node's built-in runner after the build. See [Testing](/en/backend/testing).
- This site is built with VitePress `1.6.4` and the `vitepress-plugin-mermaid` plugin. The `docs:*` commands are described in the [Scripts](/en/reference/scripts) section.
