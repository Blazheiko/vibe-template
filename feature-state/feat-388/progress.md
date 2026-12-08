# feat-388 progress

## State

Started 2026-12-08. Branch `docs/feat-388-tutorial-fast-path` from `origin/dev` (b840cd3f).

## Plan

1. Baseline under the shared lock.
2. One shared layout for new features (`shared/src/features/<name>/`), applied to the generator and the tutorial.
3. Fast path box in adding-a-feature (both locales), generator/by-hand marks in the file table.
4. Timed dry run of the tutorial; fix the stumbles.
5. Skill, gen-resource page, ADR 0005 addendum, plan status line.

## Done

- Layout: a new feature keeps `shared/src/features/<name>/contract.ts` + `schemas.ts`, imported by
  path through two `exports` patterns; no shared index edits. Bundle graph rule, route-contracts
  discovery and shared tests cover it.
- Generator writes the layout (13 files + migration, 3 edits); conflict check ignores comments
  (`pnpm gen:resource notes` was refused because of `NoteId` in a comment of ids.ts).
- Tutorial (both locales): fast path box, file table 12 (8 new, 3 edits, migration), code = the
  generator's notes output trimmed to list/create, "After gen:resource" notes per step; live JSON
  refreshed. first-endpoint `hello` on the same layout. gen-resource, shared, architecture pages,
  skill, ADR 0005 addendum, plan status.
- Baseline (`./init.sh` on d66639b0): rc 0; backend 284/4233, frontend 142/2020, playground
  12/129, landing 6/103, scripts 171/171, bundle graph 850 modules.

## Evidence of Completion

(pending)

## Notes for Next Session

(none)
