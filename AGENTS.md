# Repository Guidelines

A pnpm workspace template for business apps: `packages/backend` (uWebSockets.js, Drizzle, Redis), `packages/frontend` (Vue 3 SPA), `packages/shared` (schemas, contracts), `packages/landing` (static landing; must stay on a different origin from the app, see `documentation/landing/index.md`). The API playground is a separate repository (github.com/Blazheiko/api-playground) that reads the core's `/doc/routes`. `docs/` is internal (plans, ADRs, requirements); `documentation/` is the public VitePress site.

## Working on a feature

This repository works in **solo mode**: one feature per owner at a time, one PR per feature that carries its registry row, code and evidence. Read [`docs/agents/workflow.md`](docs/agents/workflow.md) before an implementation session; with several owners in parallel, use [`docs/agents/team-mode.md`](docs/agents/team-mode.md).

- Analysis, review and questions only read: no feature, status, branch or commit. Never start a `not-started` feature on your own initiative.
- Registry: `feature_list.json`, open features only (read `origin/dev` and open PRs); a finished feature's last commit moves its row to `docs/history/features-archive.json`. Plans: `docs/plan/`.
- Never discard, stash or overwrite changes you did not make; use a `git worktree` when the tree is dirty.
- Run `./init.sh` before changing code; do not build on a red baseline.
- State files: `feature-state/<feat-id>/progress.md` on the feature branch, removed in its last commit (together with the archive move).
- Done = `make check` clean, plus by scope `pnpm --filter frontend test:e2e` (UI), `make test-e2e-landing`, `make test-pg` / `make test-redis` (the `test-summary:` line these print, with executed and skipped counts: the suites skip without `PG_TEST_URL` / `REDIS_TEST_URL`), `pnpm docs:build && pnpm docs:verify`; the golden path checked by hand. Evidence goes in `progress.md` and the PR description.

## Branches and CI

- `dev` is the integration branch: branch from `origin/dev`, PR to `dev`, merge commit.
- No GitHub Actions on PRs to `dev`: they are merged on local evidence. A change to `.github/workflows/**` is run by hand on its branch (`gh workflow run <file> --ref <branch>`), including the failure scenarios it names, and the run links are recorded.
- `main` receives only releases: a PR `dev` → `main` with the full CI (`quality`, `e2e` required; `pg-tests`, `redis-tests`, `e2e-extra`, `docker-images`, `docs` by path), merged when green; a failure is fixed through `dev`. Then `git switch dev && git merge --ff-only origin/main && git push`. A PR merged into `main` directly (Dependabot) is merged back into `dev` right after.

## Commands

The root `Makefile` is the entry point (`make help`). Targets only delegate to pnpm scripts or `scripts/*`, each has a `## description` (checked by `make verify-makefile`), GNU Make 3.81 compatible. Every target has a pnpm equivalent (`make -n <target>`).

- `make setup` first run; `make dev` (backend, frontend, landing); `make services-up ARGS="redis s3 mailpit"`; `make db-seed ARGS=--demo`; `make test PKG=backend`.
- `make check`: build `shared`, Makefile, compose, module and skill checks, `format:check`, `typecheck`, `lint`, bundle graph (ADR 0005), `/login` cold-start budget, `i18n:check`, migration drift, `test`. Run one `make check` at a time on a machine.
- Node `^24.22.2` (`.nvmrc`), pnpm `>=9`. Dev servers and Vitest read `shared` from `src/` (`shared-source` condition); typecheck and lint build its `dist/` themselves (`tsc --build`, incremental); builds and Docker read `dist/`.

## Documentation

- A change to public backend behaviour (a route, an env variable, a middleware, a migration, the DB schema) updates its page in `documentation/backend/` in the same PR.
- Bilingual site: Ukrainian `documentation/<path>.md`, English `documentation/en/<path>.md`, changed together; `en/` links carry `/en`. A new page is one file per locale: its frontmatter `sidebar: { group, order, label? }` places it (groups in `documentation/.vitepress/config.ts`), and `docs:verify` checks every article's h1, text, sidebar entry and twin (`TWINS` in `documentation/scripts/verify-dist.mjs`: error here). An `<!--@include-->` source must be in the `paths` of `.github/workflows/docs.yml`.
- Pages are written from the code with GitHub links; unimplemented things under `::: warning План`; placeholders for secrets.

## Skills and domain docs

- Shared skills live in `.claude/skills/<name>/SKILL.md` (long sections in `references/`) and are versioned (the rest of `.claude/` is ignored); personal skills belong in `~/.claude/skills/`. `make verify-skills` (in `make check`) fails on a path, `make` target or `pnpm` script a skill names that does not exist; a skill names only what the base profile has, or a placeholder.
- The skills and the rules for writing one: `docs/agents/skills.md`. Each names its source of truth (`backend-feature`: `documentation/en/backend/adding-a-feature.md`; `scheduled-job`: "Adding a job" in `documentation/en/backend/scheduler.md`); a change to the pattern a skill describes (layering, routes, the scheduler contract, the registry scripts) updates the page (both locales) and the skill in the same PR.
- Terms: `GLOSSARY.md`; decisions: `docs/adr/`; issue tracking: `docs/agents/issue-tracker.md`.

## Toolchain notes

- TypeScript `6.0.3` pinned at the root and in frontend; `pnpm.overrides` keep `@typescript-eslint/*` on a TS 6 line, updated together with `typescript-eslint`. Every override has its reason and review date under `//pnpm.overrides` in `package.json`; CI jobs set up Node and pnpm through `.github/actions/setup`.
- Backend path aliases use explicit relative targets (`./src/app/*`); no `baseUrl`.
- `drizzle-orm` and `drizzle-kit` pinned to `1.0.0-rc.5`, upgraded together; relations use `defineRelations`, migrations the folder-per-migration format. Applied migrations are never edited.

## Style, tests, commits

- TypeScript ES modules, Prettier; explicit types at shared/backend boundaries, `type` imports, small modules. Vue components PascalCase, composables `useName.ts`, tests `*.spec.ts` / `*.test.js`. Code comments say what the code guarantees, not its history.
- Backend structure: `vendor/` is the core (`start`, `routing`, `validation`, `scheduler`, `utils`); `app/` is the application (`features`, `modules`, `shared/<domain>`, `http`, `realtime`, `scheduler/jobs`, `ports`, `start`); layers are named by file suffix (`documentation/backend/architecture.md`). `vendor/` imports nothing from `app/`, not even types: `packages/backend/src/architecture/layering.spec.ts` checks it ("core boundary"), and its lists of remaining violations only shrink.
- Vitest for backend and frontend, Node's test runner for `shared`. Tests next to the behaviour, deterministic, no network. Narrow package tests first, then `pnpm test` for shared contracts.
- Commits: concise, intent first, trailers like `Tested: …` / `Not-tested: …`. PRs: change, verification, screenshots for visible UI.
- Generated output (`dist/`, `node_modules/`, Playwright reports, coverage) is never edited by hand.
- No secrets in commits; `packages/backend/.env.example` is the configuration reference.
