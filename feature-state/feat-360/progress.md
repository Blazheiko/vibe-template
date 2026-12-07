# feat-360 progress

Phase Ф1 of `docs/plan/template-simplification-plan.md`: `make check-fast`, `make first-run`, a
minimal `packages/backend/.env.example` with `.env.optional.example`, `make env` that fills the
secrets. Branch `chore/feat-360-dev-commands` from `origin/dev` after #1160 (solo mode).

## Changes

- **`make check-fast`** (`scripts/check-fast.mjs`, 7 tests): files changed since the merge base
  with `origin/dev` (`BASE=` to change), plus staged, unstaged and untracked. Prettier and ESLint on
  those files; typecheck and tests of the changed packages (Markdown and `.env*` files affect no
  package; a `shared` change builds it and checks every package importing it); verify-makefile,
  verify-compose, migration drift and the script tests when their inputs change. No vite or docs
  build. `ARGS=--dry-run` prints the plan.
- **`make first-run`**: `setup` → `services-up` → `db-create` → `db-migrate` → `db:seed --demo`,
  then prints `make dev`.
- **`make env`** (`scripts/env-init.mjs`, 4 tests): only when `.env` is missing, copies
  `.env.example` (mode 600) and fills `APP_KEY` (32 random bytes, base64url),
  `MFA_ENCRYPTION_KEYS` (`k1:<base64 of 32 bytes>`, the format `mfa:keys` writes) and demo accounts
  `admin@example.com` / `user@example.com` with random 24-character passwords, printed once.
- **Env split:** `.env.example` 458 lines / 201 variables → 51 lines / 28 variables (addresses,
  PostgreSQL, Redis, S3 key layout, MFA keys, demo accounts). The other 173 variables with their
  comments are in `.env.optional.example`, unchanged: no variable lost, none in both files, no
  value changed (checked by script).
- **Config check:** every `src/config/*` module's export, built from the old full file and from
  the new minimal one, compared field by field. Differences only where a variable was set to an
  example or empty value in the old file and is now absent: the xAI model and `VAPID_SUBJECT`
  examples, `SENTRY_ENVIRONMENT` (now falls back to `APP_ENV`), S3 credentials `""` vs `null` (both
  mean "not configured": `s3.ts` reads them with `?? ''`), `AUTH_OTP_HMAC_KEY` (falls back to
  `APP_KEY` either way), `AUTH_FAKE_SMS_CODE` (checked only with `AUTH_SMS_PROVIDER=fake`, whose
  block includes it). The S3 key prefixes moved to the minimal file: without `S3_PREFIX=app` an
  enabled S3 would write outside the path `docker-compose.yml` opens for anonymous reads.
- Docs (both locales): Quick start, make commands, Configuration ("Match with the env
  templates"), how the backend works, your project, OAuth, scheduler, deployment; README, backend
  README, `scheduled-job` skill, `.env.prod.example`. `.gitignore` / `.dockerignore` let
  `.env.optional.example` through.

## Evidence of Completion

- `make check`: exit 0 in 204 s. Tests passed: backend 4171, frontend 2017, api-playground 129,
  landing 103, shared 168, documentation 26, scripts 151 (140 + 11 new).
- `pnpm docs:build && pnpm docs:verify`: exit 0, `verify-dist: all checks passed`.
- `make check-fast`: on this branch (scripts, Makefile, docs, env) 5 steps in 7.5 s; with one
  backend `.ts` file changed 7 steps (typecheck and tests of backend: 4171 passed) in 62 s, under a
  third of `make check`.
- **Golden path, `make first-run` on a clean worktree** with its own compose project
  (`COMPOSE_PROJECT_NAME=firstrun360`) and shifted host ports: exit 0; `.env` created with secrets
  and demo accounts; four services healthy; migrations applied; seed inserted the prompts, the
  admin with a generated TOTP factor and the user. The backend started on that `.env` answered
  `GET /api/ready` with `{"status":"ok"}`; its only warning was the CSRF fallback that the full
  `.env.example` gives too. Containers and volumes removed afterwards.
- PG / Redis / e2e suites: not run; no backend code changed.

## Notes

`make doctor` (first step of `setup`) warns that `.env` is missing on a clean clone, one step
before `make env` creates it; harmless.
