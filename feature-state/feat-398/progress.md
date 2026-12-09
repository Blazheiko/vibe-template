# feat-398: ai/support module boundary in code

## State

In progress.

## Scope

The "feat-398" section of `docs/plan/template-simplification-f4-tasks.md`: named module slots at
the assembly points (backend: routes, ws-routes, jobs, seed, startup; frontend: router, menu,
admin pages); `ai` and `support` register through them via their public entries; a boundary rule
that red-flags an import of a module from base code outside the listed assembly points; a file
inventory per module. No behaviour change, no module file deleted.

## Evidence of Completion

Pending.

## Notes for Next Session

None.
