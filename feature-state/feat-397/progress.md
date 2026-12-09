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

- `vitest run src/app/layering.spec.ts`: 33 passed. With the new collector call disabled, the two
  new tests fail (both checked).
- The collector now finds 7 more export edges in the tree (audit-actor `systemActor`,
  account-claim-service `invalidatePendingPhoneChallenges`, llm-usage-query-service `TextFilter`
  (type), prompt-service `PromptType`/`PromptUpdate` (type), db.ts `QUERY_TIMEOUT_GRACE_MS`,
  redis.ts `mainRedisOptions`); no rule flags any of them.
- `make check` exit 0: backend 4260, frontend 2020, api-playground 129, landing 103, shared 171,
  scripts 187, documentation 34.
- `pnpm docs:build && pnpm docs:verify` passed.
- No runtime code changed: test-pg / test-redis / e2e not run.
