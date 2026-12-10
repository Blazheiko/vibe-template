# feat-402: pnpm template:add <module...> in a generated project

## State

Review. Every checklist item of the "feat-402" section of
`docs/plan/template-simplification-f4-tasks.md` is done; the acceptance ran end to end.

## Scope

The "feat-402" section of `docs/plan/template-simplification-f4-tasks.md`: `pnpm template:add`
in a project made by `make new-project` takes modules from the template version recorded in
`.template.json`, checks anchors, occupied files, `requires`, migration drift and (for
`postgres: external`) the pgvector matrix before writing, generates one new module migration at
the end of the chain, applies one undoable write plan (module files, migration, `.env.example`,
`.env`, `.template.json`), prints next steps by database mode; documentation in both locales.

## Changes

- `scripts/template-add.mjs` (new): the command. Source: `git archive` of `template.commit` from
  `--from <checkout>`, or `git fetch --depth 1` from `template.repository`, renamed by the project's
  rule. Installed modules only from `.template.json` (`planAdd` takes `installed`). Checks before
  any write: names, `requires`, slots/anchors, taken files, edits, drift (`driftOf`), pgvector for
  `external` (`pgvectorCase`: `CREATE EXTENSION` in a rolled-back transaction, cases 1/2 stop).
  One migration per module (`<stamp>_<name>_module`, drizzle-kit in a temporary copy of
  `packages/backend/src`, own SQL first, strictly after the last folder). One plan via
  `applyPlan`: module files, manifests (migrations renamed), slots, edits, package deps/scripts,
  module env variables (back in place when the file is as new-project left it), `POSTGRES_IMAGE`
  in `.env.example` (and `.env` for `compose`), `.template.json`. Text writes formatted with the
  project's Prettier. Next steps by `postgres`.
- `scripts/template-project.mjs` (new): helpers shared with `new-project` that must stay in a
  project (rename rule, env edits, image, record constants); it is a rename exception, so its rule
  is not renamed in the project. `new-project.mjs` imports and re-exports them; the record gains
  `project: { name, repository }`; `template-add.test.mjs` is template-only.
- `scripts/modules.mjs`: `planAdd(..., { installed })`, `moduleFiles` exported.
  `scripts/change-plan.mjs`: `drizzleKitOf` takes `custom` (`--custom`).
- `package.json` `template:add`, Makefile `template-add`.
- `scripts/template-add.test.mjs` (10 tests): requires refusal, base + add = full (files), drift
  refusal, fault half-way, external cases 1/2/3, fetch path, record, pgvectorCase, env, parts.
- Docs (uk + en): new `guide/template-add.md`; `guide/new-project.md` (record `project`, rename
  exception, plan note), `backend/modules.md`, `backend/architecture.md` (plan warnings replaced),
  `backend/database.md` (managed DB link), `guide/your-project.md` (label 9). Task list ticked.

## Evidence of Completion

- `./init.sh` baseline on `origin/dev` f7d72fd8: exit 0.
- `make check` (template worktree): exit 0. backend 290 files / 4275 tests, frontend 144 / 2041,
  api-playground 12 / 129, landing 6 / 103, shared 171, documentation 34, scripts 230; 0 skipped;
  verify-modules OK; drift clean. (One earlier run failed only on the load-sensitive
  `upload-limits.transport.spec.ts` (20 parallel 50 MiB uploads, backend code not touched by this
  feature); it passed on the rerun.)
- `pnpm docs:build && pnpm docs:verify`: passed.
- `make test-pg` / `make test-redis` in the template: not run (no backend code changed); run in the
  generated project below.
- No `.github/workflows/**` change; no UI change (no e2e run).
- Acceptance (template at e746d607, project `make new-project NAME=acc402 PROFILE=base ARGS=--git`,
  compose PostgreSQL `postgres:16` on port 55432, Redis 56379):
    - `db:create`, `db:migrate` (14 migrations), `db:seed --demo` (admin id 1 with TOTP);
      `pg_extension` = plpgsql.
    - `pnpm template:add support` -> "support requires ai: add ai first, or together", exit 1,
      `git status` clean.
    - `pnpm template:add ai support` -> 146 files written, migrations `<stamp>_ai_module`,
      `<stamp>_support_module`; only files changed (DB still 14 migrations, plpgsql only, container
      untouched); `.env` diff = `POSTGRES_IMAGE=pgvector/pgvector:pg16` only.
    - `pnpm install`, `docker pull pgvector/pgvector:pg16` (a stale local image logged a collation
      mismatch: now a printed step), `make services-up` -> container recreated on
      `pgvector/pgvector:pg16`, same volume `acc402_postgres-data`; users 1 (admin) and 2 kept.
    - `make db-migrate` -> 16 migrations, `vector` installed; `make db-seed` -> 3 prompts inserted;
      second `db-seed` -> skipped (already_exists), still 3.
    - Backend start: "PromptService: loaded 3 prompts", job `llm-prompt-retention` registered; demo
      admin `POST /api/auth/login` -> mfa_required -> `POST /api/auth/mfa/verify` (TOTP) 200 ->
      `/api/admin/users`, `/api/prompts`, `/api/admin/knowledge-base`, `/api/admin/usage/stats` 200.
    - Project `make check` exit 0 (backend 290/4275, frontend 144/2041, scripts 194, 0 skipped;
      verify-modules 2 manifests; drift clean). Project `make test-pg` (own DB `acc402_test`,
      REDIS_TEST_URL on db 5 of the project's Redis): 76 files / 736 tests passed, 0 skipped;
      `make test-redis` 22 / 257, 0 skipped. `check-names` clean.
    - Schema equivalence: fresh DB of a `PROFILE=full` project migrated on the same server vs the
      base + add DB: catalog dump (tables, columns by name, indexes, constraints, extensions, enums,
      triggers incl. `audit_events_no_update`, functions, sequences) identical, 518 lines; sorted
      `pg_dump --schema-only` identical, 1159 lines.
    - Files: base + add vs a full project: identical but `.template.json` (profile), the two module
      manifests (migration path) and the migration folder names; module migration.sql identical.
    - `external` (copies of the base project, `postgres: external`, throwaway containers):
      case 1 `postgres:16` -> refused "has no pgvector extension", exit 1, `git status` clean;
      case 2 pgvector, role `app` (owner, not superuser) -> refused "role app may not install it",
      exit 1, clean, `vector` not left installed; case 3 superuser -> 145 files written, `.env`
      image untouched, `db:migrate` 16 migrations + vector, `db:seed` 3 prompts; case 2 after the
      admin ran `CREATE EXTENSION vector` -> "pgvector: installed", written, `db:migrate` as `app`.
    - Without `--from`: fetched e746d607 from GitHub, `template:add ai` written.
    - Forced failure half-way: `scripts/template-add.test.mjs` (faultAt 60 on a generated project,
      tree byte-identical after).
    - Throwaway containers and their anonymous volumes removed; other containers untouched.

## Review fixes

- `--root <project>` (accepted by `parseArgs`) is now in USAGE (`--help`) and in the option table
  of `guide/template-add.md` (uk + en), with `--from`.
- The six tests that work on a generated project carry `{ timeout: 300_000 }`: a hang fails
  instead of stalling `make check`. The reviewer's 30 minutes came from a loaded machine:
  `node --test scripts/template-add.test.mjs` takes 33 s at load average 26 (10 pass, 0 skipped),
  34 s inside `make check`; the base and full projects are made once per run, each test copies
  the base project (about 1.5-3.5 s per test, the first one 14 s incl. both new-project runs).
- After the fixes: `make check` exit 0 in 4 min 23 s (backend 290/4275, frontend 144/2041,
  api-playground 12/129, landing 6/103, shared 171, documentation 34, scripts 230; 0 skipped);
  `pnpm docs:build && pnpm docs:verify` passed. test-pg/test-redis not rerun (no backend code
  changed; the acceptance numbers above stand).

## Out of scope / notes

- `template:strip` in a project, automatic `requires`, nightly workflow (feat-403).
- `pnpm-lock.yaml` is not updated by the command (it changes files only): `pnpm install` is the
  first printed step.
