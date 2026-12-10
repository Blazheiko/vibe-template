# feat-403: nightly check of the base/full profiles

## State

Review. Every checklist item of the "feat-403" section of
`docs/plan/template-simplification-f4-tasks.md` is done; the workflow ran green by hand on the branch.

## Scope

The "feat-403" section of `docs/plan/template-simplification-f4-tasks.md`: a nightly + manual
workflow running `new-project PROFILE=base|full` end to end and the `template:add` scenario, each
on its own PostgreSQL image, without a module list of its own; the schema comparison `full` vs
`base + add ai support`, the pgvector matrix (three cases) for the module migration and for `add`
with `external`, the landing check; run by hand on the branch, refusal scenarios included; the plan
marks the first slice of Ф4 finished.

## Changes

- `.github/workflows/profiles.yml` (new): `schedule` (03:47 UTC) + `workflow_dispatch`. Jobs
  `base` and `full` (matrix over the profile name only): new-project → make check (cold-start
  aside) → cold-start (not blocking) → project compose PostgreSQL/Redis → db:create/migrate/seed
  --demo → build, start, MFA sign-in of the demo admin, admin route, `vector` iff a module needs
  pgvector → test-redis/test-pg (0 skipped required) → landing → check-names. Job
  `base + template:add`: base and full projects → seeded base DB → servers of the matrix (stock
  `postgres:16`; the full project's POSTGRES_IMAGE) → `requires` refusal → external cases 1/2/3
  on a clone → template:add → recreate PostgreSQL on the new image with the same volume, demo
  admin kept, db:migrate, db:seed twice (same row counts) → start + sign-in → make check →
  tests → schema catalog vs a fresh full DB → landing.
- `.github/scripts/profiles.sh` (new): the steps, one command each, runs locally too (ports via
  `PROFILES_*_PORT`). Modules come from `.template.json`, needs from `modules/<name>/module.json`
  (`infrastructure.postgres`), images from each project's `.env.example`; `add` adds the modules
  of the full project the base one lacks; the `requires` check picks the modules whose
  `requires` base lacks.
- `.github/scripts/profile-sign-in.mjs` (new): main/init → login → `mfa_required` → mfa/verify
  (TOTP of `SEED_ADMIN_TOTP_SECRET`) → `GET admin/users` 200.
- `.github/scripts/schema-catalog.sql` (new): extensions, enums, tables, columns by name,
  constraints, indexes, triggers, functions (not of extensions), sequences; `drizzle` schema out.
- `scripts/new-project.mjs`: the four files above are `TEMPLATE_ONLY` (not copied into projects).
- Docs (uk + en): `backend/deployment.md` (seven workflows, `profiles.yml`), `backend/testing.md`
  (row), `guide/template-add.md` (acceptance runs nightly; plan bullet removed),
  `guide/new-project.md` (template-only files).
- Plan: task list ticked + status; Ф4 section of the plan marks the first slice finished with the
  run link.

## Evidence of Completion

- `./init.sh` baseline on `origin/dev` dd38305f: exit 0 (backend 290/4275, frontend 144/2041,
  api-playground 12/129, landing 6/103, scripts 230).
- Template `make check` (final tree): exit 0 — verify-modules 2 manifests, drift clean; backend 290
  files / 4275 tests, frontend 144 / 2041, api-playground 12 / 129, landing 6 / 103, shared 171,
  documentation 34, scripts 230; 0 skipped.
- `pnpm docs:build && pnpm docs:verify`: passed.
- `make test-pg` / `make test-redis` in the template: not run (no backend code changed); they ran
  in the generated projects (below).
- No UI change (no frontend e2e).
- **Workflow run by hand on the branch, green:** https://github.com/Blazheiko/vibe-template/actions/runs/48496915822 (commit 7e197562; the
  workflow is not on the default branch, so it could not be dispatched: a temporary
  `push` trigger for this branch ran it and is removed in the last commit, the only difference
  to the file run).
    - `base`: postgres:16; make check (cold-start aside) green — backend 3969 passed + 13 skipped
      (module cases of base tests), frontend 1957 + 3 skipped, shared 171, documentation 34,
      scripts 194; cold-start 137650 B (within budget); MFA sign-in, admin/users 200;
      pg_extension plpgsql only; test-redis 18 files / 219 tests, test-pg 61 / 603, 0 skipped;
      no pgvector on the landing; check-names clean.
    - `full`: pgvector/pgvector:pg16; make check green (backend 4275, frontend 2041, 0 skipped);
      cold-start 140070 B over 140000 (not blocking; same as ci.yml on dev); "PromptService:
      loaded 3 prompts", MFA sign-in, admin/users 200; vector installed; test-redis 22 / 257,
      test-pg 76 / 737, 0 skipped (incl. the support pgvector migration cases 1/2/3 with
      `PG_NO_VECTOR_TEST_URL`); pgvector in en/pl/uk content and 3 built pages; check-names clean.
    - `base + template:add`: `template:add support` refused ("requires"), tree unchanged;
      external case 1 (postgres:16) refused "has no pgvector extension", case 2 (role `app`)
      refused "may not install it", both with the tree unchanged and no extension left; case 3
      written, `.env` image unchanged, db:migrate passed, vector installed; `template:add ai
support`: existing migrations unchanged; PostgreSQL recreated on pgvector/pgvector:pg16 with
      the same volume `nightly-add_postgres-data`, demo admin kept; db:migrate; second db:seed
      changed no row count (21 tables); start + sign-in, 3 prompts loaded, vector installed; make
      check green (backend 4275, frontend 2041); test-redis 22 / 257, test-pg 76 / 737,
      0 skipped; schema catalog base + add = fresh full (422 lines each); landing pgvector in
      all 3 locales.
- Earlier runs on the branch (fixed before the green one): https://github.com/Blazheiko/vibe-template/actions/runs/48479554480 (cold-start over
  budget in full/add; Vitest counts read with colours), https://github.com/Blazheiko/vibe-template/actions/runs/48480871978,
  https://github.com/Blazheiko/vibe-template/actions/runs/48482536791, https://github.com/Blazheiko/vibe-template/actions/runs/48484115744 (the Redis suite: timing cases failing),
  https://github.com/Blazheiko/vibe-template/actions/runs/48496546051 (experiment: the template's own Redis suite fails 4 such cases in the same
  job, so not project-specific). The green run needed one retry of
  `logout-all.redis.test.ts` "a stop after several DELs…" in base and add.
- **Review fixes** (independent review): `profile-sign-in.mjs` probes the routes of every module
  of the template (`MODULE_PROBES`; a template module without an entry fails the run): 200 when
  the project's `.template.json` has the module, 404 when not; `GET prompts` must list exactly the
  `llm_system_prompts` rows (counted by `profiles.sh app` after the seed) and at least one, so
  "db:seed creates the prompts" and "promptService.load() reads them" are asserted, not logged.
  `profiles.sh add` fails when a pgvector module leaves POSTGRES_IMAGE at the running image;
  project dirs are resolved to absolute paths (relative dirs work); `new-project.test.mjs` checks
  every `TEMPLATE_ONLY` path is in the template and absent from a base/full project;
  `backend/deployment.md` (uk + en) names the module-route checks.
    - Run by hand on the branch, green: https://github.com/Blazheiko/vibe-template/actions/runs/48501102591
      (commit fad02fca with the temporary push trigger, reverted next). `base`: prompts,
      support/chat/history, admin/knowledge-base 404; test-redis 18/219, test-pg 61/603, 0 skipped.
      `full`: the three 200, 3 prompts loaded; test-redis 22/257, test-pg 76/737, 0 skipped.
      `base + template:add`: POSTGRES_IMAGE now pgvector/pgvector:pg16, second seed same counts
      (21 tables), the three 200 with 3 prompts loaded; test-redis 22/257, test-pg 76/737,
      0 skipped; schema catalog 422 = 422 lines. One retry of `logout-all.redis.test.ts` "a stop
      after several DELs" in full and add (known, see below).
    - Locally (relative project dirs, own ports 55432/55433, containers and volumes removed after):
      base app step 404 x3, full 200 x3 + 3 prompts, requires refusal, add + app 200 x3 + 3 prompts;
      negative: prompts deleted in full → the app step fails ("llm_system_prompts holds 0 rows").
    - Template `make check` after the fixes: exit 0 (backend 290/4275, frontend 144/2041,
      api-playground 12/129, landing 6/103, shared 171, documentation 34, scripts 230; 0 skipped);
      `pnpm docs:build && pnpm docs:verify` passed; `node --test scripts/new-project.test.mjs` 11/11.
- Local run of the same script (macOS, Docker, own ports and containers, all removed after):
  add scenario (requires, external 1/2/3, add, recreate, seed twice, sign-in, test-pg 76/737 and
  test-redis 22/257 0 skipped, schema identical 422 lines, landing) and a base profile (sign-in,
  landing, check-names).

## Out of scope / notes

- `check-cold-start` is a separate step that does not fail the run: on GitHub runners the `/login`
  budget is over on `dev` (ci.yml quality red, known); the profile projects show the same numbers
  (full 140070 B). Fixing the budget is its own feature.
- The Redis suites (`*.redis.test.ts`) have timing-sensitive cases (CLIENT PAUSE, TTL, leases) that
  fail intermittently on a busy runner and on a loaded laptop, in the template as well
  (run 48496546051). The nightly gives each test up to two retries (`--retry=2`); hardening
  those tests is a follow-up.
- In a generated project the documentation still mentions `profiles.yml` (deployment and testing
  pages) while the file is template-only; same class as the new-project doc leftovers noted in
  feat-401.
