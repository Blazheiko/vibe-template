# feat-406 — oauth module

Task list: docs/plan/template-simplification-f4-tasks.md (feat-406).

## State

- Done 2026-12-10. `modules/oauth/module.json`; backend entries `app/modules/oauth/{routes,ports}.ts`,
  repositories in `app/repositories/oauth/` (slot `repositories`), tables in
  `database/modules/oauth.ts`; frontend `src/modules/oauth/` (slots `router`, `sign-in-options`,
  `account-sign-in`, the account section lazy). `full` = ai, support, oauth.
- Migrations: oauth DDL out of `…_init`, `…_oauth_link_verifications` (only the
  `password_reset_tokens.target_email` column left), `…_auth_token_expires_at_idx`;
  `…_drop_oauth_tokens` deleted, prevIds relinked; snapshots stripped; new
  `20261210105340_oauth_module`. ADR 0008 addendum 2026-12-10.
- Base tests that went through OAuth: cases moved into module tests, or defined only with the
  module (`itWithModule`); unit specs of claim/reset take `test-support/fake-module-ports.ts`.
- Nightly probe: `oauth` in MODULE_PROBES (`/auth/oauth/providers`, `/auth/sign-in-methods`).

## Evidence of Completion

- Baseline `./init.sh`: everything green but one known-slow spec timing out under load
  (`oauth-service.spec.ts`, 132/132 when run alone).
- Schema of a fresh database after the new chain = before (pg_dump --schema-only, lines
  normalised; only pg_dump's random `\restrict` tokens differ). Migration drift clean.
- `make check`: exit 0 — backend 4279, frontend 2041, shared 171, api-playground 129, landing
  103, documentation 34, scripts 231.
- `make test-pg`: 78 files, 739 passed, 0 skipped. `make test-redis`: 23 files, 257 passed,
  0 skipped.
- `pnpm --filter frontend test:e2e`: 370 passed (Chromium); 82 Firefox tests fail to launch the
  browser locally (known).
- `pnpm docs:build && pnpm docs:verify`: passed.
- Golden path by hand (`.github/scripts/profiles.sh` locally, own containers, removed after):
  base project — demo admin sign-in with MFA, admin/users 200, `auth/oauth/providers` and
  `auth/sign-in-methods` 404, no `vector`; full — the same routes 200 (0 providers), prompts
  loaded, `vector` installed; base + `template:add ai oauth support` — `requires` refusal,
  image swap with the volume kept, demo admin kept, seed twice same counts, schema catalog
  identical to full (422 = 422 lines). Base project typecheck and unit tests green
  (backend, frontend) before the final fixes; the workflow run covers make check and the
  PG/Redis suites of the projects.
- profiles.yml run on the branch: see the PR.

## Notes for Next Session

- feat-407 (push): oauth-pre-hijack.pg.test.ts and sign-in-audit read push tables; the
  push-dependent parts need the same treatment.
