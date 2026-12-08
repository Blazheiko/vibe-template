# feat-379 progress

Ф3 of `docs/plan/template-simplification-plan.md`, `mfa` step 1: the passkey routes
(`account/passkeys`, `auth/passkey`) move to `app/features/mfa/` in the new route syntax. Branch
`refactor/feat-379-features-mfa-passkeys` (solo mode). Owner decision: `mfa` moves in two PRs into
one folder, because Ф4 strips `mfa` (passkeys/TOTP/SMS) as one module. Step 2 (`account/mfa`,
TOTP, recovery codes, step-up, the second sign-in step, `webauthn-ceremony`) is a separate feature
into the same folder.

## Current state

Implemented; PR open to `dev`.

- `app/features/mfa/`:
    - `routes.ts`: `passkeySignInRoutes` (public group `auth/passkey`, `session_web` +
      `csrf_guard`, 30/min) and `passkeyRoutes` (`authenticatedGroup` `account/passkeys`,
      `session_web` + `csrf_guard`, then `auth_guard`, 20/min; `allowInRecovery` on list,
      registerOptions, register, remove as before). Schemas next to each route; both keep their
      place in `http-routes.ts`.
    - `passkey-controller.ts` (from `controllers/http/auth/`): handlers `(context, userId)`.
    - `passkey-sign-in-controller.ts` (new): `passkeyOptions` and `passkeyVerify`, moved out of
      `AuthController` unchanged.
    - `passkey-service.ts` (from `services/auth/mfa/`; only the controller and tests use it).
    - `passkey-sign-in-service.ts` (from `services/auth/mfa/passkey-sign-in.ts`, renamed so its
      layer is `service`: a feature file without a layer name may not reach repositories).
    - `index.ts`: exports `recordCounterRegression`, which the second sign-in step
      (`mfa-sign-in.ts`) and the step-up (`step-up.ts`) of the MFA core call.
    - tests: `passkey-service.pg.test.ts`, `passkey-sign-in-http.pg.test.ts`.
- Stays in `services/auth/mfa/` for step 2: `webauthn-ceremony.ts` (shared with the second step
  and step-up; feature code imports it from there), `passkey-login-challenges.ts` (holds both the
  passwordless challenges and the second-step ticket challenges used by `mfa-sign-in.ts`), and the
  tests of the core (`passkey-step-up`, `passkey-only-recovery`, `staff-passkey-mode-http`,
  `staff-factor-removal`, which now imports the moved `passkey-service`).
- Registry: `contract-schemas/passkeys.ts` removed; `contract-schemas/auth.ts` passes every auth
  contract but `passkeyOptions` / `passkeyVerify`.
- Pinning specs updated deliberately (no assertion weakened): `sign-in-gate.spec.ts` (the
  passkey `auth.login(` call site is `features/mfa/passkey-sign-in-service.ts: verify`),
  `staff-policy-consumers.spec.ts` (consumer path), `entity-id-inputs.spec.ts` (mock path,
  `rename(c, USER_7)`), `eslint.config.ts` (the no-conditional-expect ignore entry follows the
  moved test). `webauthn-architecture.spec.ts` and `recovery-routes.spec.ts` unchanged and green.
- Docs (uk + en): auth, mfa, controllers, routing, web-and-api-routes.

## Evidence of Completion

(filled below)
