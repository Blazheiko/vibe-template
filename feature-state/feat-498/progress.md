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

- Spec first: the new "lists every declared variable" test failed with `CSRF_ALLOW_INSECURE`, `NODE_ENV`,
  `OAUTH_FRONTEND_MFA_URL`; green after adding the two to `.env.optional.example` and `NODE_ENV` to
  `NOT_IN_TEMPLATES` (set by the Dockerfile and compose files, not by a template).
- Base profile: `make new-project` strips a module's `env` variables from the template. The support manifest
  listed the four `SUPPORT_*_RATE_LIMIT_*` variables, which `config/throttle-policies.ts` (kept in base,
  `inBase`) still declares, so a base project would fail the new check: removed them from the support `env`
  list (they stay in the base template). `OAUTH_FRONTEND_MFA_URL` added to the oauth `env` list.
- Re-verified leads: logs JSON by `isProductionLike` (logger.ts); `pnpm test` = `pnpm -r test && pnpm
test:scripts`; prompts routes in `features/prompts/routes.ts` via `modules/ai/routes.ts`; 9 workflows,
  `postgres-image.yml` is `workflow_call` only; CI triggers only on PRs/pushes to `main`.
- `dotenv/config`: every CLI entry point in `src/scripts/` that reads `src/config/`; `mfa:keys` / `queue:keys`
  parse `.env` themselves (`mfa-keys-env.ts`).
- Not applied: the history paragraph in configuration.md ("Це змінило поведінку…") is outside this plan step.
- Review fixes: `APP_KEY` is required at every start (token-handler.ts throws at import below 32 chars or with
  `your-secret-key` / `change-me`); minimum table, Application table and "all problems at once" updated. Spec
  no longer adds `DATABASE_ENV_SPEC` itself (database-pool.ts declares it). Principle 6: feat numbers and
  history phrases removed from the seven pages, kept as current behaviour or rationale.
