# feat-397 — layering import collector sees a re-export through a local name

## State

In progress on `fix/feat-397-layering-local-reexport`.

## Scope

- `packages/backend/src/app/layering.spec.ts`: an imported name exported again without `from`
  (`export { a }`, `export { a as b }`, `export default a`, `export const b = a`, a namespace
  import exported) becomes an `export` edge to the module it was imported from.
- Negative tests built from source text through the collector.
- `documentation/backend/architecture.md` (+ `en/`): the cross-feature rule follows these
  re-exports too.

## Evidence of Completion

Pending.
