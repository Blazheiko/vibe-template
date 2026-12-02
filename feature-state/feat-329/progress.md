# feat-329 — progress

Spec: `docs/plan/typescript-hardening-2-spec.md` (feat-329). Branch
`chore/feat-329-layering-compiler-api` from `origin/dev` @ `72925731` (registry with feat-329
`in_progress`, #1022).

## State

Implementation complete; the full `make check` is still to be run (see Evidence) before
`review`.

## What changed

- **`packages/backend/src/app/layering.spec.ts`** rewritten on the TypeScript Compiler API:
    - One `ts.createProgram` over the backend `tsconfig.json` (`noResolve`, `noLib`, so only the
      backend sources are parsed; no type check). Imports come from the AST: `import`,
      `import type`, `export … from`, dynamic `import()` and `typeof import()`. Each specifier is
      resolved with `ts.resolveModuleName` (the tsconfig `paths`, NodeNext, a shared resolution
      cache), so `#app/...`, `#logger` and relative paths meet at one file.
    - Type-only edges: `import type`, `import { type A }` with only type specifiers (no default),
      `export type … from`, `export { type A } from` with only type specifiers, `typeof import()`.
    - **Layer rules unchanged** (same importers, same forbidden targets), now matched on the
      resolved file instead of the specifier text. They still count every form, types included
      ("not even as types", architecture.md):

        | Rule                                      | Before (specifier text)                       | Now (resolved file)                           |
        | ----------------------------------------- | --------------------------------------------- | --------------------------------------------- |
        | controllers/middlewares/websocket → repos | starts with `#app/repositories`               | target under `app/repositories/`              |
        | outside repositories → only the barrel    | `#app/repositories/…-repository.js`           | target `app/repositories/**/*-repository.ts`  |
        | barrel exports every repository module    | `'./x.js'` substring in the barrel            | `export … from` edges of the barrel           |
        | audit-events repository keys              | unchanged (dynamic import of the module)      | unchanged                                     |
        | repositories do not log                   | `#logger` or `…/logger.js`                    | target `…/logger.ts`                          |
        | scheduler → no repositories               | `#app/repositories` or `/repositories/` regex | target under `app/repositories/`              |
        | readiness → no scheduler                  | `#app/scheduler` or `/scheduler/` regex       | target under `app/scheduler/`                 |
        | services → no `db` / `schema`             | `#database/db.js`, `#database/schema.js`      | target `database/db.ts`, `database/schema.ts` |

    - New: a resolver guard (every `.`/`#` specifier resolves inside `src`, the three main forms
      are seen, an alias and a relative path to `app/repositories/index.ts` meet) and **no cycles
      in the backend runtime import graph** (all non-test files of `packages/backend/src`, type-only
      edges excluded; Tarjan SCC). `KNOWN_CYCLES` holds dated exceptions; a stale entry fails too.
- **Cycles found: 0 runtime cycles.** (Counting type-only edges as well there would be 2 SCCs:
  `push-notification-log-repository ↔ push-subscription-repository`, and a 9-file SCC in
  `vendor/start` + `vendor/utils/network` + `vendor/utils/routing/serialize-routes.ts`. Both are
  type-only, so allowed; `KNOWN_CYCLES` is empty.)
- **Docs:** `documentation/backend/architecture.md` (uk, en): how the check works and the new
  no-cycles rule. `.claude/skills/backend-feature/SKILL.md`: the same in "Architecture rules".
  The adding-a-feature tutorial only names the test and the barrel rule, both still true; no
  change.

## Evidence of Completion

- **Baseline** (`pnpm install`, `make check` before changes): `format:check` and `typecheck`
  green; the baseline lint was stopped after ~50 min (machine swapping, 7 parallel type-aware
  eslint runs from sibling worktrees). The final `make check` below is the full gate.
- **Spec duration:** `layering.spec.ts` 10 tests, ~2.2 s for the file alone (program build +
  ~2300 import edges over 409 files), 5–7 s wall time with Vitest start-up.
- **Manual proof** (each line appended to a real file, `vitest run src/app/layering.spec.ts`,
  then `git checkout` of the file; every case `Tests 1 failed | 9 passed (10)` naming the line):

    | #   | Form                             | Line added                                                                                  | Failing test (offender)                                                             |
    | --- | -------------------------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
    | 1   | static import, alias             | `auth-controller.ts`: `import { userRepository } from '#app/repositories/index.js'`         | controllers … do not import repositories                                            |
    | 2   | static import, relative          | `auth-controller.ts`: `… from '../../../repositories/index.js'`                             | controllers … do not import repositories                                            |
    | 3   | `import type`                    | `auth-controller.ts`: `import type { UserRow } from '#app/repositories/index.js'`           | controllers … do not import repositories                                            |
    | 4   | `import { type X }`              | `auth-controller.ts`: `import { type UserRow } from '#app/repositories/index.js'`           | controllers … do not import repositories                                            |
    | 5   | `export … from`, relative        | `middlewares/kernel.ts`: `export { userRepository } from '../repositories/index.js'`        | controllers … do not import repositories                                            |
    | 6   | `export type … from`             | `websocket/ws-coordinator.ts`: `export type { UserRow } from '#app/repositories/index.js'`  | controllers … do not import repositories                                            |
    | 7   | dynamic `import()`               | `scheduler/scheduler.ts`: `void import('../repositories/index.js')`                         | the scheduler does not import repositories                                          |
    | 8   | `typeof import()`                | `scheduler/scheduler.ts`: `export type Repos = typeof import('#app/repositories/index.js')` | the scheduler does not import repositories                                          |
    | 9   | repository past the barrel, rel. | `services/core/main-service.ts`: `… from '../../repositories/user/user-repository.js'`      | outside app/repositories … through the barrel                                       |
    | 10  | `#logger` in a repository        | `user-repository.ts`: `import logger from '#logger'`                                        | repositories do not log                                                             |
    | 11  | side-effect import, relative     | `readiness-service.ts`: `import '../../scheduler/scheduler.js'`                             | readiness does not depend on the scheduler                                          |
    | 12  | `db` from a service, relative    | `main-service.ts`: `import { db } from '../../../database/db.js'`                           | services do not query the database directly                                         |
    | 13  | runtime cycle                    | `user-repository.ts`: `import '#app/repositories/index.js'`                                 | no cycles: `app/repositories/index.ts <-> app/repositories/user/user-repository.ts` |
    | 14  | type-only cycle (control)        | `user-preferences-repository.ts`: `import type {} from '#app/repositories/index.js'`        | passes: `Tests 10 passed (10)`                                                      |

    Cases 2, 5, 7, 9, 11, 12 (relative paths, export-from, dynamic import) passed unnoticed under
    the old regex test.

- **Docs:** `pnpm docs:build && pnpm docs:verify` → `verify-dist: all checks passed`.
- **`make check` — NOT complete.** On the final tree: `build:shared`, `format:check` ("All
  matched files use Prettier code style!") and `typecheck` (all 6 packages) green; the run was
  then killed by the agent host for low system memory during `pnpm lint` (sibling worktrees
  running type-aware eslint in parallel, ~19 GB swap in use). A first full run had failed in
  typecheck on `layering.spec.ts` (a `Set<ImportKind>.has(string)`), fixed. Narrow checks on the
  changed file after that fix: `tsc --noEmit -p packages/backend` clean, `eslint
src/app/layering.spec.ts` clean (it caught the deprecated `ImportClause.isTypeOnly`, replaced
  by `phaseModifier === SyntaxKind.TypeKeyword`), `vitest run src/app/layering.spec.ts` →
  `Tests 10 passed (10)`, and the 14 proof cases re-run with the same results. **A full `make
check` (lint + the whole `pnpm test`) must be run before this goes to review.**

- **Golden path:** `pnpm --filter backend test` runs the spec with the suite; a layer violation or
  a new runtime cycle fails it with `<file> -> <specifier>` / the cycle's members.

## Notes for Next Session

- `import { type A }` (the eslint `inline-type-imports` fix style) is counted as type-only, as the
  spec asks, but under `verbatimModuleSyntax` it still emits an empty `import {}` that loads the
  module (2 such imports in `src/app/services/auth`). It binds nothing, so it cannot read a
  half-initialised module; the cycle check is about bindings.
- The same helper could check `shared` / `frontend` for cycles (out of scope per the spec).
