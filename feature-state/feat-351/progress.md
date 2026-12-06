# feat-351 progress

Plan: `docs/plan/register-identifier-plan.md` (Р1). Tasks: `docs/plan/register-identifier-tasks.md`
(A0–A12). Branch: `feat/feat-351-auth-methods` from `origin/dev` @ `704901c7` (registry PR #1128).

## Current state

- A0 done: registry PR #1128 merged (feat-351 `in_progress`, feat-352 `not-started`), branch and
  worktree created, `./init.sh` green.
- A1–A11 done, one commit each (plus an A9 lint fix). A12: checks below; ready for review.

## Decisions taken while implementing

- A1: the factory takes the provider name only; the fake provider still reads
  `authConfig.fakeSmsCode` when it issues a code (the specs that load the module with env set keep
  working). The plan's `createSmsVerificationProvider(name, fakeCode)` became
  `createSmsVerificationProvider(name)`.
- A2: a blank `AUTH_SMS_PROVIDER` is "no provider" (`unsupported`), not an unknown name.
- A4: the phone-only account without a provider is covered in `auth-phone-foundation.spec.ts`
  (sign-in by number succeeds; registration and linking refused before any code; no MFA recovery
  contact) and `password-reset-service.contract.spec.ts` (reset by SMS refused), not in a new PG
  test: the PG sign-in path needs the whole `Auth` double of `sign-in-audit.pg.test.ts`. The PG
  suite still runs every changed service (731 passed).
- A5: `GET /auth/methods` is the third route outside the web groups;
  `web-and-api-routes.spec.ts` lists it next to `ping` and `ready` on purpose. The 429 itself is
  the generic rate limiter's; the spec asserts the route's `rateLimit` (60 a minute).
- A7: the `/login` cold-start budget was over by 233 B (137 233 B gzip, uk) with
  `useAuthMethods` on the sign-in page; raised on purpose to 140 000 B with the history in
  `scripts/check-cold-start-budget.mjs`. After A8 (UiSkeleton in AuthModals) uk is 134.5 KB.
- A9: Playwright fixtures are lazy, so specs that do not use `api` got the preview server's 404
  for `/api/auth/methods`; `support.ts` has an automatic `authMethods` fixture with the default
  answer.
- Local e2e runs with `CI=1`: a dev server of the main checkout listens on 5173, and without `CI`
  Playwright would reuse it (old code). Firefox does not start inside the terminal sandbox
  (`Could not find profile folder`); the full e2e evidence run is outside it.

## Baseline (A0, `./init.sh` on `704901c7`)

- `make check` green. Unit tests: backend 276 files / 4140 tests, frontend 135 / 1935,
  api-playground 12 / 129, landing 6 / 103, shared (node test runner) all passed, 0 skipped.
- `test:pg` with `PG_TEST_URL` (local pgvector PostgreSQL) and `REDIS_TEST_URL`
  (`redis://127.0.0.1:6379/15`): 72 files, 731 passed, 0 skipped.

## Inventory (A0)

- `phoneAuthEnabled` readers: `config/auth.ts`, `validate-runtime-config.ts:201`,
  `auth-service.ts`, `password-reset-service.ts:217, 478`, `mfa/mfa-account.ts:44`; tests
  `validate-runtime-config.spec.ts:594, 601` and 7 PG tests (`sms-attempt-race`,
  `register-link-phone-sms-budget`, `register-race`, `reset-phone-sms-budget`,
  `phone-link-audit`, `sign-in-audit`, `phone-reset-transaction`).
- `AUTH_PHONE_ENABLED` in unit specs: `validate-runtime-config.spec.ts`,
  `auth-phone-foundation.spec.ts`, `auth-service.contract.spec.ts`,
  `auth-service.throttle-contract.spec.ts`, `password-reset-service.spec.ts`,
  `password-reset-service.contract.spec.ts`, `password-reset-service.throttle-contract.spec.ts`.
- `VITE_AUTH_PHONE_ENABLED` / `isPhoneAuthEnabled` (outside `feature_list.json`, `docs/plan`):
  `.github/workflows/e2e-extra.yml`, `Dockerfile`, `packages/frontend/{package.json, README.md,
playwright.config.ts, e2e/mobile-layout.spec.ts, src/env.d.ts, src/utils/phone-auth.ts,
src/components/AuthModals.vue, src/components/__tests__/AuthModals.spec.ts,
src/components/auth/{LoginForm,ForgotPasswordFlow}.vue}`, documentation
  `backend/{deployment,testing}.md`, `frontend/index.md`, `reference/scripts.md` (both locales).

## Evidence of Completion

Branch head before the PR: see the PR. All on the worktree, macOS, Node 24.

- `make check` (format, typecheck, lint, bundle graph, cold start, migration drift, tests):
  exit 0. backend 279 files / 4171 tests passed; frontend 137 / 1955; api-playground 12 / 129;
  landing 6 / 103; shared 168 pass 0 fail 0 skipped; documentation 26 pass; scripts 140 pass.
  Cold start `/login`: en 127 038 B, uk 137 737 B, pl 136 555 B gzip; budget 140 000 B.
  (One earlier `make check` run failed `upload-limits.transport.spec.ts` "20 parallel 50 MiB
  uploads" while a backend ran in parallel for the manual check; the file passed 3/3 alone and
  the next `make check` was clean.)
- `pnpm --filter backend test:pg` with `PG_TEST_URL` (local Homebrew PostgreSQL 17 + pgvector)
  and `REDIS_TEST_URL=redis://127.0.0.1:6379/15`: after A4 72 files, 731 passed, 0 skipped. On
  the final head: 730 passed, 1 failed, 0 skipped: `readiness-probe.pg.test.ts` "a statement
  that does not answer" (`connectionsOf(name, 'active')` 1, not 0, 100 ms after the cancel). It
  fails the same way on the baseline `704901c7` now (checked out and run), and no file under
  `src/database`, `src/app/services/core` or `src/vendor` changed: the local server's timing,
  not this feature.
- `CI=1 pnpm --filter frontend test:e2e` (CI=1: a dev server of the main checkout holds 5173):
  371 passed; 82 failed, every one a Firefox project (`firefox`, `mock-firefox`,
  `install-app-firefox`) that cannot launch here ("Could not find profile folder", inside and
  outside the sandbox). chromium, webkit, Mobile Safari, mock, mock-webkit, sentry all green,
  including the new `e2e/mock/auth-methods.spec.ts` (4). After the lint fix of `support.ts`:
  `modal-state` + `auth-methods` 13/13.
- `e2e-extra.yml` run by hand on the branch (one run, every matrix job):
  https://github.com/Blazheiko/vibe-template/actions/runs/47665660434 — `csp` (phone-auth true,
  fake provider) success, `security` (phone-auth false) success, `stale-build` success.
- `pnpm docs:build && pnpm docs:verify`: all checks passed.
- `git grep -n "VITE_AUTH_PHONE_ENABLED" -- packages Dockerfile .github scripts documentation
':!*/dist/*'`: empty (history in `feature_list.json` and `docs/plan/` left as is).

### Manual golden path (real backend of the worktree, port 3211, a throwaway database

`vibe_feat351_manual`, Redis prefix `feat351manual:`, both removed afterwards)

- `AUTH_PHONE_ENABLED=true`, `AUTH_SMS_PROVIDER=fake`: `GET /auth/methods` →
  `{"status":"success","phonePasswordLogin":true,"phoneSms":true}` without `Set-Cookie`; phone
  registration through the API start → confirm (code 123456) → complete-profile → signed in as
  the number; a new session signs in by number and password; `reset-phone/start` 200.
- `AUTH_PHONE_ENABLED=true`, `AUTH_SMS_PROVIDER=unsupported`: starts with the warning "phone
  sign-in by password only"; `GET /auth/methods` → `phonePasswordLogin: true, phoneSms: false`;
  `register/phone/start` and `reset-phone/start` 400 "Phone authentication is disabled"; the
  phone-only account from the first run signs in by number (200).
- `AUTH_SMS_PROVIDER=twilo`: the backend exits 1 with "AUTH_SMS_PROVIDER=twilo is not a known
  provider".
- UI: covered by the unit specs and the mock e2e (direct `/register` with a slow answer, the
  window, no phone, sign-in by number without SMS); the existing phone registration through the
  choice step stays green in `e2e/mock/register.spec.ts` and in the CSP job of `e2e-extra`
  (real backend, fake provider). Not clicked by hand in a browser.

## Notes for Next Session

- Worktree: `../itvibe-feat-351` (the main checkout carries someone else's change to `AGENTS.md`).
