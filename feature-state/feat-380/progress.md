# feat-380 progress

Ф3 of `docs/plan/template-simplification-plan.md`, `mfa` step 2: the rest of MFA moves to
`app/features/mfa/` in the new route syntax. Branch `refactor/feat-380-features-mfa` (solo mode).

## Current state

Implemented; PR to `dev` open for review. No Close/archive commit yet.

## What was done

- Moved to `features/mfa/`: `MfaController` (now `(context, userId)`), the second sign-in step
  (`mfa-sign-in-service.ts`, new `mfa-sign-in-controller.ts`), the step-up (`step-up-service.ts`,
  new `step-up-controller.ts`), `totp-service`, `recovery-codes-service`, `mfa-reset-service`,
  `mfa-notice-service`, `contact-links-service`, `mfa-ticket`, `passkey-login-challenges`,
  `webauthn-ceremony-service` and their tests; `contract-schemas/mfa.ts` removed.
- Kept in `services/auth/mfa/` (read by sign-in, permissions, role assignment and the seed):
  `mfa-account`, `require-proof`, `staff-policy`, `privileged-actor`, `totp`, `mfa-secret-box`.
- The second-step and step-up routes stay in the `auth` group at their places
  (`mfaSignInRoutes`, `stepUpRoutes` from `features/mfa/routes.ts`); the step-up ones through the
  new `signedInRoute` of `routing/contract-route.ts`. `account/mfa` is `mfaRoutes`
  (`authenticatedGroup`).
- `features/mfa/index.ts`: `startSecondStepIfRequired`, `SecondStepRequired`, `SecondStepMethod`,
  `PendingOAuthLink`, `retireCompletedTicket`, `mfaResetService`; `recordCounterRegression` no
  longer exported.

## Evidence of Completion

- Baseline `./init.sh` on the Start commit (clean worktree): green.
- Route table (`routesHandler(httpRoutes)`, origin/dev 521f9c3e vs branch): 99 routes, identical
  order, method, url, middlewares, group and route limits, `allowInRecovery`, validators, response
  schemas and descriptions; only the 11 handler names differ.
- `make check`: green. Backend 283 files / 4222 tests (+3 `signedInRoute`), frontend 2020,
  landing 103, api-playground 129, shared 168, documentation 34, scripts 159; lint 0 errors
  (3 warnings, as on the baseline); no migration drift.
- `make test-pg` (throwaway pgvector pg16 on 5440, Redis 7 on 6390): 72 files, 731 passed,
  0 skipped.
- `make test-redis`: 22 files, 257 passed, 0 skipped.
- `pnpm docs:build && pnpm docs:verify`: passed.
- Golden path: the PG HTTP suites run a real server over the moved routes (second step by TOTP,
  recovery code and passkey, `auth/mfa/state`, step-up, TOTP setup/confirm/disable, recovery
  codes, the administrator and CLI reset, a recovery session). No frontend change; e2e not run.
