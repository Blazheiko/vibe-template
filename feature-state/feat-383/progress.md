# feat-383 progress

Ф3 of `docs/plan/template-simplification-plan.md`, `auth` step 1 of 2: the registration, sign-in
and sign-out slice of auth moved to `app/features/auth/` in the new route syntax. Branch
`refactor/feat-383-features-auth-sign-in` (solo mode).

## Split

- Step 1 (this feature): `auth/methods` group; register email/phone (4), login, logout,
  recovery/finish, logout-all; their handlers (`features/auth/sign-in-controller.ts`);
  `auth-service.ts` (whole) and `dummy-password-hash.ts` with their unit and PG tests;
  `phone-bound-session.ts` (shared by both slices, exported through `index.ts` until step 2).
- Step 2 (feat-384, `not-started`): change/forgot/reset password incl. phone, verify/resend email,
  link phone/email, sign-in methods/unlink; the rest of `controllers/http/auth`; password-reset,
  email-verification, sign-in-methods, SMS challenge, notices and their tests; the mixed PG suites
  in `services/auth`; `contract-schemas/auth.ts` removed. Shared files (auth-success,
  new-sign-in-notice, generate-ws-token, session-token-check, session-guard, ws-session-revocation,
  throttles, `services/auth/mfa/*`) are decided one by one (import cycles through index.ts).

## Current state

Implemented; PR #1186 open (review), not merged.

## Evidence of Completion

- Baseline `make check` on origin/dev 3da9ef4b: exit 0 (backend 4224, frontend 2020,
  api-playground 129, landing 103).
- Route table (`routesHandler(httpRoutes)`), origin/dev vs branch: 99 routes identical in every
  field but the handler name of 9 routes.
- `make check`: exit 0 (backend 283 files / 4224, frontend 2020, api-playground 129, landing 103;
  lint 0 errors, same 3 warnings).
- `make test-pg`: 73 files, 734 passed, 0 skipped. `make test-redis`: 22 files, 257 passed,
  0 skipped (pgvector pg16 on 5440, Redis 7 on 6390).
- `pnpm docs:build && pnpm docs:verify`: passed.
- Golden path: covered by the PG/Redis HTTP suites over the moved routes (logout and push record,
  logout-all cleanup, registration races, SMS budgets, phone link audit, mfa sign-in, recovery).
