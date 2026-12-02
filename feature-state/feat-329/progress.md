# feat-329 — progress

Spec: `docs/plan/typescript-hardening-2-spec.md` (feat-329). Branch
`chore/feat-329-layering-compiler-api` from `origin/dev` @ `72925731` (registry with feat-329
`in_progress`, #1022).

## State

Implementation complete and verified; ready for `review`.

## What changed

- **`packages/backend/src/app/layering.spec.ts`** rewritten on the TypeScript Compiler API:
    - One `ts.createProgram` over the backend `tsconfig.json` (`noResolve`, `noLib`, so only the
      backend sources are parsed; no type check). Imports come from the AST: `import`,
      `import type`, `export … from`, dynamic `import()` and `typeof import()`. Each specifier is
      resolved with `ts.resolveModuleName` (the tsconfig `paths`, NodeNext, a shared resolution
      cache), so `#app/...`, `#logger` and relative paths meet at one file.
    - Type-only edges: `import type`, `export type … from`, `typeof import()`. `import { type A }`
      and `export { type A } from` stay runtime edges: under `verbatimModuleSyntax` they emit an
      empty `import {}` / `export {} from` that loads the module and fixes evaluation order.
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
- **`make check` (full, after the last edit, 2026-12-02, coordinator run):** exit 0.
  `verify-makefile: 55 targets OK`; verify-compose passed; `format:check` clean; `typecheck` all
  packages; `lint` 0 errors (3 pre-existing frontend warnings); `check-bundle-graph: 844
modules, no schema and no validator library`; cold-start /login en 120.8 KB within budget;
  tests: backend `Test Files 275 passed (275)`, `Tests 4120 passed (4120)`; frontend `131
passed (131)`, `1862 passed (1862)`; landing `6 / 103 passed`; api-playground `11 / 115
passed`; shared `tests 164, pass 164, fail 0`; documentation `tests 26, pass 26`; scripts
  `tests 47, pass 47`. Earlier agent runs had been killed for low memory (six worktrees in
  parallel); this run replaces them.
- **PG / Redis suites:** not in scope (the change is a test-only spec plus docs; no DB or Redis
  code).

- **Golden path:** `pnpm --filter backend test` runs the spec with the suite; a layer violation or
  a new runtime cycle fails it with `<file> -> <specifier>` / the cycle's members.

## Notes for Next Session

- Coordinator review: `import { type A }` was first counted as type-only; changed to a runtime
  edge (an empty `import {}` still evaluates the target first, so a cycle through it can expose
  a TDZ binding on the other side). The cycle check stays green with no exceptions.
- The same helper could check `shared` / `frontend` for cycles (out of scope per the spec).
