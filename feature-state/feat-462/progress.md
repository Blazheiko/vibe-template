# feat-462: ADR 0010 + useApiQuery and usePagedList

Task list: docs/plan/template-simplification-f6-tasks.md (section feat-462).

## State

- Done 2026-12-16: ADR 0010 (`docs/adr/0010-frontend-data-layer.md`), `useApiQuery` and `usePagedList`
  (`packages/frontend/src/composables/`), 23 specs, one per line of the behaviour table.
- No screen uses them yet: feat-464 migrates the four lists.

## Evidence of Completion

- Baseline `./init.sh` on origin/dev: exit 0.
- `make check`: exit 0 (frontend 2094 tests, backend 4632, landing 103). `/login` cold start 143.5 KB
  against the 147.5 KB budget (composables are not imported yet, so the entry did not change).
- The first `make check` had one backend failure, `auth-service.contract.spec.ts` confirmPhoneLink, a 15 s
  timeout under load; the file alone passed three times (97/97) and the second full `make check` was clean.
  Not related to the frontend-only change.
- `pnpm --filter frontend exec vitest run src/composables`: 224 passed; typecheck and eslint clean.
- Golden path: behaviour of the table exercised by specs (abort on input change, stale answer dropped,
  invalid_cursor retried once, `current` kept on a later page, duplicate rows once, enabled=false aborts).
- Not run: `test:e2e` (no UI change), `docs:build` (the ADR is internal, outside `documentation/`).

## Notes for Next Session

feat-464 starts from these: `firstPageExtras: ['current']` for the sessions, `itemKey` is `id` by default.
