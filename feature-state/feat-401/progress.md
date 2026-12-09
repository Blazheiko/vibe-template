# feat-401: make new-project NAME=... PROFILE=base|full

## State

Done. All items of the "feat-401" section of `docs/plan/template-simplification-f4-tasks.md`
are done; the acceptance ran end to end for both profiles.

## Scope

The "feat-401" section of `docs/plan/template-simplification-f4-tasks.md`: `make new-project`
creates a project in a separate directory (the template checkout stays unchanged), applies the
profile with a consistent migration chain, writes `.template.json`, sets `POSTGRES_IMAGE` by the
installed modules, keeps the landing pgvector mention only in `full`, renames the template by a
documented rule, empties the registry, generates secrets; the Git history decision; the
"New project" documentation page (uk + en) and the Makefile target.

## What changed

- `scripts/new-project.mjs` (+ `new-project.test.mjs`), `make new-project NAME= PROFILE= [DIR=]
[ARGS="--repo o/n --git --no-lockfile"]`, `pnpm new-project`; `check-names --root <dir>`.
    - Copy = `git archive HEAD` of the checkout (only read); the target must be absent or empty
      and outside it.
    - Profile: `strip` of the other modules, their migration folders removed and the snapshot
      `prevIds` joined over them, manifests, package deps/scripts, env variables (with their
      comment) removed; `POSTGRES_IMAGE` = `postgres:16` / `pgvector/pgvector:pg16` by
      `infrastructure`.
    - Rename rule (`renameRules`) and exceptions (`LICENSE`, author pages, `docs/`,
      `.template.json`; built author pages and the docs search index in the check); renamed files
      formatted with the template's Prettier.
    - Empty `feature_list.json` and features archive; template-only tools removed (new-project,
      its Makefile target and script, `modules.test.mjs`, `modules/profiles.json`); `.env` via
      env-init plus `APP_NAME`, `REDIS_PREFIX`; `.template.json` (repository, commit, tag,
      profile, modules, `postgres: compose`); `pnpm install --lockfile-only`; `--git`: one commit.
    - Git history decision: created only with `--git`, checked in the test and the acceptance.
- What a working `base` needed (a stripped tree was not an application before):
    - module tables moved from `database/schema.ts` to `database/modules/{ai,support}.ts` (module
      files); `drizzle.config.ts`, the drift check and `change-plan.mjs` read
      `[schema.ts, database/modules/*.ts]`; module relations dropped from `relations.ts` (no query
      used them); boundary rule: a module may import the tables of a module it requires;
    - base tests that list the whole app are module-aware (`test-support/modules.ts`,
      `frontend/src/__tests__/modules.ts`): route contracts, route permissions, upload limits, WS
      routes, job registry, env parsing, layering and module-boundary samples, menu, admin pages,
      dashboard, access sync, public address; module cases moved next to the module
      (`support-id-inputs.spec.ts`, `llm-usage-id-inputs.spec.ts`,
      `kb-screenshot-replacement.pg.test.ts`, `schema-feat-081.pg.test.ts` →
      `app/modules/support/`, history-order assertions into `prompt-audit.pg.test.ts` /
      `kb-audit.pg.test.ts`); the audit lock test uses a user row;
    - `useSessionLifecycle` types its slot array (empty in `base`);
    - manifest field `edits` (`{ file, with, without }`): `support` owns the pgvector phrase of
      the landing (en, uk, pl); checked by `verify-modules`, applied by strip/add;
      `verify-modules` works without a profiles file (a generated project).
- Docs (uk + en): new `guide/new-project.md`; `backend/modules.md`, `backend/database.md`,
  `backend/ai.md`, `reference/make.md`, `guide/your-project.md`; task list and inventory.

## Evidence of Completion

- `./init.sh` baseline on `origin/dev` (010a96e3): green (backend 288/4272, frontend 144/2039,
  scripts 207).
- Template `make check`: exit 0 — verify-makefile 62 targets, verify-modules 2 manifests, drift
  clean, cold start 136.3/136.7 KB; backend 290 files / 4275 tests, frontend 144 / 2041,
  api-playground 12 / 129, landing 6 / 103, shared 171, documentation 34, scripts 217 (0 fail,
  0 skipped).
- Template `make test-pg` (throwaway `pgvector/pgvector:pg16` as `PG_TEST_URL`, `postgres:16` as
  `PG_NO_VECTOR_TEST_URL`, `redis:7-alpine` as `REDIS_TEST_URL`): 76 files / 737 tests passed,
  0 skipped. `make test-redis`: 22 files / 257 tests passed, 0 skipped.
- `pnpm docs:build && pnpm docs:verify`: passed.
- `node --test scripts/new-project.test.mjs`: 9/9 (both profiles from HEAD into a temp dir,
  template `git status` unchanged after a run and a refused second run, `--git`, refusals, rename
  rule, chain join, env removal).
- Acceptance, `PROFILE=base` (`make new-project NAME=acme PROFILE=base DIR=<scratch> ARGS=--git`):
  template `git status` clean after the run, after a refused re-run and a refused DIR inside the
  checkout; project `git status` clean after `--git`; `pnpm install --frozen-lockfile`;
  `make check` exit 0 (backend 263 files / 3969 passed + 13 skipped: the module cases of base
  tests; frontend 138 / 1957 + 3 skipped; scripts 194; drift clean; verify-modules 0 manifests); throwaway `postgres:16` → `db:create` → `db:migrate` →
  `db:seed --demo` → backend start → demo admin `POST /auth/login` → `mfa_required` →
  `POST /auth/mfa/verify` (TOTP) 200 → `GET /api/admin/users` 200; `pg_extension` = plpgsql only;
  no `llm_*` / `support_*` tables; `/api/prompts`, `/api/admin/knowledge-base`,
  `/api/admin/usage/stats` 404; no `llm-prompt-retention` job; `make test-pg` 61 files /
  603 tests, 0 skipped.
- Acceptance, `PROFILE=full` on `pgvector/pgvector:pg16`: `make check` exit 0 (backend 290/4275,
  frontend 144/2041, scripts 194); migrate + seed (3 prompts inserted); `vector` in
  `pg_extension`; the 4 module tables; start: "PromptService: loaded 3 prompts", job
  `llm-prompt-retention` registered; the same MFA login → admin users 200; `/api/prompts`,
  `/api/admin/knowledge-base`, `/api/admin/usage/stats` 200; `make test-pg` 76 files /
  737 tests, 0 skipped.
- Names: `pnpm build` + `pnpm docs:build` in both projects, then `check-names` clean in both.
- Landing: `base` — no `pgvector` in `packages/landing/src` nor in the built `index.html` of en,
  uk, pl; `full` — one mention in each of `content/{en,uk,pl}.ts` and each built locale.
- No `.github/workflows/**` change; no UI behaviour change (frontend runtime: a type annotation
  only), so no e2e run.
- A flake seen once in a loaded `make check` of a base project:
  `vendor/start/upload-limits.transport.spec.ts` (20 parallel 50 MiB uploads, a 400 instead of
  413/429); 3/3 green alone; the spec is not changed here.

## Review fixes

- `--git` after a failed `pnpm install --lockfile-only`: no commit; the run stops with "made but
  not committed" (test with a failing `pnpm` on PATH).
- The commit's identity: the `--git` test sets `GIT_AUTHOR_*` / `GIT_COMMITTER_*` (a CI runner
  has none); a failed commit names `user.name` / `user.email` and keeps the made project.
- A failure before the project is complete removes what was written (test on a template of
  profiles only).
- `verify-modules` requires `modules/profiles.json` when the tree has no `.template.json` (test).
- `support` edits: the pgvector row, note and mentions of `README.md`, and `OPENAI_API_KEY` of
  `.env.prod.example`; checked in generated `base` (gone, Prettier clean, verify-modules) and
  `full` (kept after the rename, verify-modules 2 manifests).
- `backend/architecture.md` (uk + en): the stale "new-project is not implemented" warning now
  names only `template:add`.
- Evidence after the fixes: template `make check` exit 0 (verify-makefile 62, verify-modules 2
  manifests and profiles, drift clean, cold start 136.3/136.7 KB; backend 290 / 4275, frontend
  144 / 2041, api-playground 12 / 129, landing 6 / 103, scripts 220, 0 fail, 0 skipped);
  `pnpm docs:build && pnpm docs:verify` passed; a `base` project with `--git` (lockfile step
  on): one commit, clean tree, `pnpm install --frozen-lockfile` ok, `format:check` clean. No
  backend runtime code changed after the PG/Redis runs above, so `make test-pg` /
  `make test-redis` were not re-run.

## Out of scope (noted)

- The AI disclosure banner (`App.vue`), `/ai-policy` and the support card of
  `DashboardView.vue` stay in base (Vue templates have no slots yet): in `base` the dashboard
  card points at a missing `/support`. A follow-up feature (inventory updated).
- Module documentation pages (`backend/ai.md` …) stay in a `base` project; so do the shared
  contracts, permissions, audit actions and locale texts (`inBase`).
- `template:add` (feat-402), migration squashing.
- In a generated project, `guide/new-project.md` (uk + en) and the `new-project` row of
  `reference/make.md` stay (the row says the target is template-only); its link to
  `scripts/new-project.mjs` is renamed to the project's repository, where the file is absent.
  Removing them needs link and table rewrites across several pages: a follow-up.
- The "AI providers" row of `README.md` stays in `base` (Optional; part of the AI text left
  for the follow-up above).

## Notes for Next Session

- After review: the archive move is the last commit.
