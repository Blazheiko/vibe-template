# feat-351 progress

Plan: `docs/plan/register-identifier-plan.md` (Р1). Tasks: `docs/plan/register-identifier-tasks.md`
(A0–A12). Branch: `feat/feat-351-auth-methods` from `origin/dev` @ `704901c7` (registry PR #1128).

## Current state

- A0 done: registry PR #1128 merged (feat-351 `in_progress`, feat-352 `not-started`), branch and
  worktree created, `./init.sh` green.

## Baseline (A0, `./init.sh` on `704901c7`)

- `make check` green. Unit tests: backend 276 files / 4140 tests, frontend 135 / 1935,
  api-playground 12 / 129, landing 6 / 103, shared (node test runner) all passed, 0 skipped.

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

_pending_

## Notes for Next Session

- Worktree: `../itvibe-feat-351` (the main checkout carries someone else's change to `AGENTS.md`).
