# feat-465: retire createResource

Task list: docs/plan/template-simplification-f6-tasks.md (section feat-465).

## State

- Done 2026-12-16. Outcome: `createResource` stays, for exactly two stores (`stores/push.ts` 60 s, `stores/support.ts` 30 s); the plan allows a small utility with two real consumers. `useApiQuery` has no TTL / cross-screen dedupe, so moving them would add parameters to it and risk the delivery logic of the support store.
- The utility is slimmer: no generic, no `load()`, no `shouldUseCache`, no `getCachedValue` (149 -> 115 lines). ADR 0010 (decision 7) records why it stays and that a third consumer reopens the decision.

## Evidence of Completion

- `make check`: exit 0 (frontend 2156 tests, backend 4632, landing 103); `/login` 143.4 of 147.5 KB.
- `pnpm --filter frontend test:e2e` (mock): 278 passed, 0 failed.
- `utils/__tests__/resource-state.spec.ts` (8, new; the utility had none): one read for concurrent callers, the freshness window, a forced read aborts the one in flight, `markStale`, a failed read, an aborted read leaves no error, `reset()`, `isAbortError`. Written first against the old code, green on both.
- Store-level guarantees already pinned and green: support "drops the answer of a read that started before the conversation was cleared", "does not wipe the conversation when the latest page cannot be read", "forgets the pages on reset"; push "loads once within its window, and again after a reset".
- `base` project (`make new-project NAME=f6-check PROFILE=base`): `verify-modules` clean; `utils/resource-state.ts` and its spec stay there unused, because a module manifest cannot share a file between two modules.
- Not clicked through in a browser; no UI change.

## Notes for Next Session

- The Ф6 acceptance "createResource out of use" is met in the form the plan allows (a small utility with two consumers).
