# feat-396: Playwright mocks of the auth user follow the shared contract

## State

Implemented; PR to `dev` open, awaiting review.

## Scope

- `packages/frontend/e2e/mock/support.ts`: `SIGNED_IN.user` lacks `createdAt`, `updatedAt`,
  `emailVerified`; `LoginResponseSchema` rejects it (review of PR #1197).
- Every hand-written session user and auth/init answer in `packages/frontend/e2e` follows its
  shared schema; the shared fixtures live in a module without the Playwright runtime and are
  validated by a Vitest spec (with a negative control).

## Evidence of Completion

- Fixtures: `packages/frontend/e2e/mock/fixtures.ts` (no Playwright runtime, type imports from
  `shared` only). `SIGNED_IN` `satisfies LoginResponse` and now carries `emailVerified`,
  `createdAt`, `updatedAt`; `initAnswer` / `initRecoveryAnswer` return `InitResponse`;
  `api.setSession` takes a `SessionUser`, so every session user of the specs (19 mock files,
  `mobile-layout.spec.ts`, `e2e-visual/visual.spec.ts`) goes through `sessionUser()` and tsc refuses
  one without the contract fields. The default auth answers of `support.ts` (methods, mfa/state,
  passkey/options, oauth/providers, anonymous init) moved there too.
- Found by the schema check: the OAuth providers mock answered `status: 'success'`; the contract
  says `'ok'`. Fixed.
- `src/__tests__/e2e-fixtures.spec.ts`: 14 tests, each fixture against its schema (Login,
  Register, Init, AuthMethods, MfaState, PasskeyLoginOptions, OAuthProviders); negative
  controls: a user without `createdAt` is refused by `LoginResponseSchema` and
  `InitResponseSchema`, and by the type (`@ts-expect-error`, verified to fire). Removing
  `createdAt` from `SIGNED_IN` by hand: 3 tests fail and `tsc -p e2e` fails.
- `make check` exit 0 (after rebase on origin/dev e41994e1): backend 4260, frontend 2034,
  api-playground 129, landing 103, shared 171, documentation 34, scripts 187.
- `pnpm --filter frontend test:e2e`: 370 passed, 82 failed, all `browserType.launch` of Firefox
  (known on this machine: `firefox` 3, `mock-firefox` 78, `install-app-firefox` in `mock` 1).
  Passed: `mock` (chromium) 274, `mock-webkit` 78, `sentry` 9, `chromium` 3, `webkit` 3.
- Not run: `test:visual` (the visual user stays unverified, as before, so baselines keep the
  email reminder); docs untouched.

## Notes for Next Session

None.
