# feat-384 progress

Ф3 of `docs/plan/template-simplification-plan.md`, `auth` step 2 of 2: the credential and
identifier slice of auth moved to `app/features/auth/` in the new route syntax. Branch
`refactor/feat-384-features-auth-credentials` (solo mode).

## Current state

Implemented; PR #1187 open for review. The details (what moved, what stays in `services/auth` and why,
the index surface, the pinning specs, the docs) are in the PR description.

## Evidence of Completion

- Baseline `make check` on origin/dev d9c88b2b (clean worktree, before any edit): green; backend
  283 files / 4224 tests, frontend 2020, api-playground 129, landing 103.
- Route table: `routesHandler(httpRoutes)` dumped on origin/dev d9c88b2b and on this branch; all
  99 routes identical in order, method, url, middlewares, group and route limits,
  `allowInRecovery`, validators, response schema, description and key set. Only the 12 handler
  names differ (`bound <name>` → `<name>`, or `handler` for the 7 `signedInRoute` routes).
- `make check` on the branch: exit 0. Backend 283 files / 4224 tests (files moved, none added),
  frontend 2020, api-playground 129, landing 103. Lint 0 errors, the baseline's 3 warnings. No
  migration drift.
- `make test-pg` (throwaway pgvector pg16 on 5440, Redis 7 on 6390): 73 files, 734 passed,
  0 skipped.
- `make test-redis`: 22 files, 257 passed, 0 skipped.
- `pnpm docs:build && pnpm docs:verify`: passed. Every GitHub link in documentation/,
  .claude/skills/, docs/adr/ and the backend README points to an existing file (script).
- The typecheck example of the how-backend-works guide checked by renaming `identifier`:
  first non-test error `features/auth/auth-service.ts(989,50)`.
- Golden path: the PG/Redis HTTP suites run the moved routes over a real server and stores
  (password reset by mail and by phone, the SMS budgets and races, one-time token races, the
  reauth/reset links, session revocation over HTTP, sign-in audit, the token clean-up job). No
  frontend change, so e2e was not run.
