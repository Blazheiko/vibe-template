# feat-480: Optimistic locking in gen:resource and gen:screen

## State

In progress on `feat/feat-480-optimistic-locking-generators`.

## Context

Plan `docs/quality/code-quality-gaps.md`, section "P0. Lost update у `gen:resource` і
`gen:screen`": generated tables get a `revision` counter; contracts carry it; generated
`update()` / `delete()` write with id + owner + revision and bump it in the same statement; 409
with a dedicated stale-record `ErrorReason` versus 404 for a missing or foreign row; `gen:screen`
sends the revision and shows the reload message only for that reason, keeping the input.

## Baseline

`origin/dev` @ `c307251a`. `./init.sh` in a clean worktree of `origin/dev` did not finish green
for an environmental reason: every failing test took ~1077 s (one system-wide stall, load
average 71, the machine likely slept), and the full-repo ESLint ran 3 h. No failure was a code
failure. The gate is `make check` on the branch (below), which includes all of origin/dev.

## Design

- Table: `revision integer NOT NULL DEFAULT 1` (same term as `user_preferences.revision`); the
  migration is still the one `CREATE TABLE` drizzle-kit writes, so `migrationProblems` is unchanged.
- Contracts: `revision` in every row (`<One>Schema`), required in `Update<One>InputSchema`,
  `DELETE` as `?revision=` (`Remove<One>QuerySchema`, `PositiveIntFromString`): a DELETE has no body
  in this core (`body-methods.ts`).
- Repository: `update(userId, id, revision, data)` writes `WHERE id AND user_id AND revision` and
  sets `revision = revision + 1` in the same `UPDATE`; `delete(userId, id, revision)` likewise.
- Stale vs missing: on zero rows the service does an owner-scoped `findForUser` (`missingOrStale`):
  found → 409 `conflict` with the new `ErrorReason.record.staleRevision` (`stale_revision`), else 404. The read only reveals the owner's own rows; a row deleted in between answers 404.
- Frontend: the form keeps the row as opened and sends its revision with PATCH and DELETE;
  `errorText` returns `errors.reason.stale_revision` only for that reason (any other 409 keeps the
  server message); the form or dialog stays open with the input; the list reloads quietly.
  `api.newTab()` added to `e2e/mock/support.ts` for the two-tab spec.
- Mutants: no generated resource is committed, so the runner gained a `generate` step: each pass
  runs `pnpm gen:resource mutant-probes` from the (mutated) template, then the checks on the
  generated code; generated paths are removed after each pass. The 10–15 bound now counts the
  domain mutants only.

## Evidence of Completion

- `make check` (commit `354c6213`): green. backend 331 files / 4633 tests, frontend 160 / 2172,
  landing 6 / 103, shared 177, documentation 51, scripts 314 (node --test).
- `make test-pg`: `test-summary: pg executed 797, skipped 0, failed 0`.
- `pnpm --filter frontend test:e2e`: 279 passed (55.7 s).
- `pnpm docs:build && pnpm docs:verify`: `verify-dist: all checks passed` (after fixing the uk
  anchor: VitePress slugs `й` as `и`, `#запис-змінили-в-іншіи-вкладці`).
- `pnpm mutants --only revision-generated-update,revision-generated-delete`: KILLED 2 (both by
  `pg`, control green: gen, tsc, lint, pg), recorded in `docs/quality/mutants.md`.
- Generator acceptance (scratch worktree of `354c6213`, discarded after): `pnpm gen:resource
demo-items && pnpm gen:screen demo-items`, no manual edit; backend and frontend typecheck exit 0;
  ESLint and Prettier on the generated files clean; backend unit 2 files / 12 tests; generated PG
  test 5 / 5; frontend unit spec 11 / 11; mock e2e `demo-items.spec.ts` 2 / 2 (incl. two tabs).
  Migration: `"revision" integer DEFAULT 1 NOT NULL`. By hand: the revision condition removed
  from the generated UPDATE → 2 PG tests fail; from DELETE → 1 fails; the conflict text bound to
  any 409 → "another 409 keeps the message of the server" fails. `--remove` of both took it out.
- Generator tests: `node --test scripts/gen-resource.test.mjs` 29 pass, `gen-screen.test.mjs` 13,
  `mutants.test.mjs` 25.
- Golden path: the two-tab mock e2e is the golden path of the screen (open, edit in both tabs,
  conflict, input kept, reopen, save). No live run against a real backend (the generator writes no
  live spec).

## Review fixes (round 2)

- The revision is bounded by its int4 column (`1 <= number.integer <= 2147483647`) in
  `Update<One>InputSchema`, `<One>Schema` and `Remove<One>QuerySchema` (shared has no int4 helper;
  the bound is inline in the generated schemas, which adds no imported names that could collide).
  A new generated `routes.spec.ts` runs the route validators: 3000000000 and `?revision=99999999999`
  give 422 `validation_failed`, so they never reach PostgreSQL (22003, a 500).
- The generated e2e spec imports Playwright's `Page` and `Route` as `PwPage` and `PwRoute`; they left
  RESERVED, so `gen:resource routes` works again. `pages` was refused on origin/dev already
  (`page` is a local name of the generated service); a generator test records both.
- `node --test`: gen-resource 30, gen-screen 14, mutants 25.
- Scratch worktree of `7a2a00e2`, discarded after: `gen:resource` + `gen:screen` of `demo-items`
  and `routes`, no manual edit; backend and frontend typecheck and ESLint clean; backend unit 6
  files / 28 tests (incl. both `routes.spec.ts`), PG 2 / 10, frontend unit 2 / 22, mock e2e 4 / 4.
  The bound removed by hand from the generated schemas → both `routes.spec.ts` tests fail.
- `make check` at `4296d858`: green. backend 331 files / 4633 tests, frontend 160 / 2172, landing
  103, shared 177, documentation 51, scripts 316.

## Merge of origin/dev (round 3)

- `git merge origin/dev` (4f10290f, merge commit): feat-486 (#1329) and feat-482 (#1331). The only conflict was `docs/quality/mutants.md`. Resolved from dev's text (the route-csrf rows and "Закрито (feat-486)") plus the generator-mutants paragraph. The generated block was rendered by the runner's own `renderSection` / `dataComment` over the merged JSON data (dev's 15 results + the 2 revision-generated-* results), not edited by hand. Summary: KILLED 17, SURVIVED 0 (усього 17).
- Catalogue: 17 mutants, 15 non-generator. `node --test`: mutants 25/25, gen-resource 30/30, gen-screen 14/14, tsconfig-flags 5/5, eslint-guard 3/3.
- feat-482 flags. In a scratch worktree of the merge, gen:resource + gen:screen demo-items and routes. Frontend typecheck failed with TS2379 (exactOptionalPropertyTypes): the view passed `fieldErrors.<field>` (string | undefined) to UiField's optional `error`. Fixed in `9eebe4e8`: the template passes `?? ''` (UiField: an empty string is no error), and the gen-screen test asserts it. After the fix: frontend typecheck 0 errors, eslint clean (view, unit spec, mock e2e spec), frontend unit 22/22, mock e2e 4/4 (two-tab tests included). Backend typecheck, unit 28, PG 10/10 also green; removing the int4 bound fails both routes.spec tests. The scratch worktree has been removed.
- `pnpm docs:build && pnpm docs:verify`: verify-dist: all checks passed.
- `make check` at 9eebe4e8: exit 0. Backend 4633, frontend 2172, landing 103, shared 177, documentation 51, scripts 324.
