# feat-481: Env validation semantics

## State

Implemented on `chore/feat-481-env-validation` (from `origin/dev` 92f1ee9c); PR to `dev` open
for review. Not merged, `make feature-finish` not run.

## Context

Plan `docs/quality/code-quality-gaps.md`, section "P1. Валідація конфігурації": every env
variable declares its empty-value semantics (default, disable, error); env-reader accumulates
errors; `validate-runtime-config` reports all groups and modules at once; groups are checked for
completeness when activated; module variables only when the module is in the profile.

## Design

- `vendor/utils/env/env-semantics.ts`: `EmptySemantics = 'default' | 'disable' | 'error'`,
  `declareEnv(spec)` (process-wide registry, conflicts kept), `checkEnvGroup`, `emptyValueError`.
  `error` means: a variable written empty is a startup error; an absent one still takes the default.
- `createEnvReader(env, spec)`: every read (`int`, `bool`, `string`, `optional`) applies the
  declared semantics and throws on an undeclared name; `group(label, names)` (all-or-none, every
  member `disable`); `report(problem)` for a module's own checks.
- Each config module exports a `*_ENV_SPEC` (the semantics, next to the reads).
  `config/database.ts` keeps no imports (drizzle-kit): plain `DATABASE_ENV_SPEC`, declared by
  `database-pool.ts`; `readDatabaseConfig()` collects every problem, `resolveDatabaseConfig()`
  throws them together, and the default export is `resolveDatabaseConfig()`: it throws at import,
  so no pool (server or CLI script without `validateRuntimeConfig`) gets a default in place of a
  bad value (`PGSQL_SSL=requir` never becomes a plain connection). Template variables the server never reads:
  `config/env-outside-server.ts`.
- `validate-runtime-config.ts`: `collectRuntimeConfigProblems()` gathers every problem (no throw in
  between), `validateRuntimeConfig()` throws one `RuntimeConfigError` (one problem: its own message;
  several: `Invalid configuration, N problems:` + one line each). Module checks return `string[]`;
  `MODULE_CONFIG_CHECKS` is the `config` slot (array entries `aiModuleConfigCheck,` …); the oauth
  module gets its own check (`app/modules/oauth/config.ts`, slots in `modules/oauth/module.json`).
- Groups: S3 (`S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`), SMTP server
  (`SMTP_HOST`, `SMTP_FROM_EMAIL`) + `SMTP_ENABLED=true` with neither, SMTP login, each OAuth
  provider, VAPID, TURN.
- `config/env-semantics.spec.ts`: every variable of `.env.example` and `.env.optional.example`
  (commented `# NAME=` examples included) is declared; no conflicting declarations; an `error`
  variable is never empty in a template unless `make env` fills it.

## Semantics (summary; the table is in documentation/backend/configuration.md, "Empty values")

- `error`: PORT, HOST, DOMAIN, APP_URL, APP_ENV, PGSQL_HOST, PGSQL_PORT, PGSQL_USER, PGSQL_DB_NAME,
  REDIS_HOST, REDIS_PORT, QUEUE_PAYLOAD_KEYS, QUEUE_DEDUPE_KEY (the queue keys through
  getQueueKeysError; `make env` fills them).
- `disable`: APP_KEY, APP_UNIX_PATH, CDN_URL, REDIS_PASSWORD, CORS_ALLOWED_ORIGINS,
  TRUSTED_PROXY_CIDRS, CSP_REPORT_URI, CSP_SENTRY_ORIGIN, CSP_EXTRA__, SMTP_HOST/USER/PASSWORD/
  FROM_EMAIL/REPLY_TO, S3_BUCKET + keys, OAuth provider variables, VAPID keys, provider API keys,
  SENTRY_DSN, SENTRY_RELEASE, TURN__, SEED_*_EMAIL/PASSWORD.
- everything else `default`.

## Behaviour changes

- `PORT=`, `HOST=`, `DOMAIN=`, `APP_URL=`, `APP_ENV=`, `PGSQL_HOST=` (…) written empty stop the
  start; absent, they keep their defaults.
- Invalid body sizes (`APP_MAX_*_BODY_SIZE=abc`, `0`) are startup errors instead of a silent default.
- `FRONTEND_URL=` is APP_URL; `VAPID_SUBJECT=`, `SENTRY_ENVIRONMENT=`, model names, OAuth frontend
  URLs, `S3_*_PREFIX=` written empty are their defaults (before: an empty string).
- A partly filled group is a startup error and the feature stays off (before: silently off, or a
  failure at the first call for SMTP login).
- `SESSION_ANON_TTL` and the `PGSQL_*` problems still throw at import (the session store and the
  pools read them without the startup check); the `PGSQL_*` problems now come in one message.
- All problems are reported in one run.

## Evidence of Completion

- Baseline `./init.sh` (clean worktree of origin/dev, after an aborted first run in the feature
  worktree): only the known flaky `upload-limits.transport.spec.ts` failed (backend 4632/4633);
  rerun alone: 7/7 passed.
- `make check` (at e57e2956): EXIT 0; backend 335 files / 4687 tests, frontend 160 / 2172,
  landing 6 / 103, shared 177 pass, documentation 51 pass, scripts 311 pass. Lint: 5 pre-existing
  warnings in frontend e2e specs, 0 errors.
- First `make check` found `template-add.test.mjs` (a renamed project formats the default VAPID
  subject differently); fixed with `DEFAULT_VAPID_SUBJECT`; `node --test
scripts/template-add.test.mjs scripts/new-project.test.mjs`: 27/27.
- `pnpm docs:build && pnpm docs:verify`: `verify-dist: all checks passed`.
- `make test-pg` (PG_TEST_URL on the local 5432 server, a throwaway `vibe_test_*` database):
  `test-summary: pg executed 517, skipped 0, failed 0, 22 files ran no test`.
- `make test-redis` (REDIS_TEST_URL db 15): `test-summary: redis executed 259, skipped 0, failed 0`.
- Boot: `.env` from `make env` (`scripts/env-init.mjs`), `tsx src/index.ts` with PORT=3481:
  validation passed (`Starting application on port 3481`), then the start stopped at the first
  query: the local PostgreSQL on 5432 belongs to another project and has no `vibe_template`
  database (3D000), outside this change. With `PORT= HOST= S3_BUCKET=uploads VAPID_PUBLIC_KEY=pub`
  the start stops once with `Invalid configuration, 3 problems:` listing all of them.
- Compose and env files grepped: `docker-compose.yml`, `docker-compose-prod.yml`,
  `docker-compose-prod.smoke.yml`, `.env.prod.example`, `scripts/prod-smoke.sh`, playwright
  configs and workflows give no `error` variable an empty value; their empty values
  (`APP_UNIX_PATH`, `CSRF_ALLOWED_ORIGINS`, `CSP_*_ORIGIN`, `SMTP_USER`/`SMTP_PASSWORD`, OAuth and
  VAPID keys) are `default` or `disable`, and their groups are complete or empty.

- Review of PR #1333: `config/database.ts` returned defaults for bad `PGSQL_*` values and only
  `validateRuntimeConfig` reported them, which the CLI scripts never call. Fixed: the default
  export throws at import, and `SESSION_ANON_TTL` throws again. Audit: those were the only two
  modules where a throw had turned into report-only. Every other `configError` existed before
  this change, and its consumers are unchanged (run-job checks the scheduler, purge-llm-prompts
  checks database-pool and ai). New tests: importing `database/pool-options.js` with
  `PGSQL_SSL=requir`, with `PGSQL_PORT=abc` + `PGSQL_HOST=` (both problems in one message), and
  with valid values; importing `config/session.js` with `SESSION_ANON_TTL=soon` / `0s`.
- Base profile: `node scripts/new-project.mjs --name envbase --profile base` into the scratchpad,
  `pnpm install`, full `make check`: EXIT 0 (backend 288 files / 4007 passed + 21 skipped,
  frontend 1633 + 3 skipped, landing 103, scripts 269 pass). The config slot is empty and the
  module env lines are gone.
- Full profile: same, `make check`: one failure, the known flaky
  `upload-limits.transport.spec.ts` (backend 4691/4692, frontend 2172); rerun alone: 7/7.
  Both projects deleted.
- After the review fix, `docs:build` + `docs:verify`: all checks passed; `make check` on the branch
  (at c44e300e, merges cleanly with origin/dev):
  EXIT 0; backend 4693/4693, frontend 2172, landing 103, shared 177, documentation 51, scripts 311.

## Notes for Next Session

- None.
