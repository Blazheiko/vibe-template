# feat-498 progress

## Goal

Plan section "feat-498. Конфігурація, інфраструктура, шаблони env" in
`docs/plan/documentation-accuracy-plan.md`: backend configuration, database, deployment, observability, storage,
testing and ai pages match the code (both locales); `.env.optional.example` lists every optional variable;
`env-semantics.spec.ts` checks code → templates.

## Plan

1. Extend `env-semantics.spec.ts` (code → templates) and see it fail.
2. Add `CSRF_ALLOW_INSECURE` and `OAUTH_FRONTEND_MFA_URL` to `.env.optional.example`; spec green.
3. Fix the listed page claims (re-verified against code), plus "minimum to run locally" in configuration.md.

## Notes
