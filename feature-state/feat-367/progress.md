# feat-367 progress

Ф3 of `docs/plan/template-simplification-plan.md`: a row id declared in one place (`defineRowId`),
option (a) chosen by the owner. Branch `refactor/feat-367-define-row-id` (solo mode).

## Current state

Implemented, in review.

- `database/ids.ts`: `defineRowId(name)` returns the constructors `parse` (text from outside →
  id | null) and `of` (an id the app or the database wrote → id, throws otherwise); each id is
  `export const X = defineRowId('X')` + `export type X = RowIdOf<typeof X>`. `RowId` is
  `Brand<bigint, string>` (no list; no other bigint brands exist).
- `app/domain/ids.ts`: `export *` of database/ids.ts plus the SMS challenge id and `toEntityId`.
- 56 files migrated: `parseXId(raw)` → `XId.parse(raw)`, `asUserId` / `asSupportMessageId` /
  `asSupportArticleId` → `XId.of`.
- New table: one place (was four edits in two files). Tutorial: 21 → 20 files.
- Docs: ADR 0007 addendum, tutorial, controllers, database, architecture (uk/en), skill, plan
  (brand modules stay apart: bundle boundary).

## Evidence of Completion

- Baseline: dev @ b1d24a7e = tree of #1169 that passed `make check`.
- `ids.spec.ts`: `of` for text and bigint, throws naming the brand; type checks: two declarations
  are two brands (`@ts-expect-error` on a mix), a bare bigint is not an id, any declared id is a
  `RowId`. The tutorial's `defineRowId('NoteId')` is the one under test.
- `make check`: exit 0. backend 4202, frontend 2020, landing 103, api-playground 129; migration drift:
  none (drizzle-kit still loads schema.ts); bundle graph 850 modules, no schema.
- `make test-pg` (PG + Redis URLs): 72 files, 731 passed, 0 skipped. `make test-redis`: 257 passed.
- `pnpm docs:build && pnpm docs:verify`: all checks passed.
- Not run: frontend e2e (no frontend change).
