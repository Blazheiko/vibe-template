# feat-453 — Beginner setup and architecture guides

Document the generator, daily workflow and architecture in Ukrainian and English. Verify the generated site and both setup paths.

## Scope (owner decisions, 2026-12-16)

- `getting-started.md` is shortened to a Make-only first-day path; its Docker sections move to a page of their own (both locales).
- The P1 recommendations of the architecture review (CSRF policy, production-mode consistency) are code changes and a separate feature, not part of this one. This feature is documentation only.

## State

- Branch `docs/feat-453-beginner-guides` from `origin/dev` (421e5f2d).
- Baseline: `./init.sh` first run failed at frontend test startup (`ENOTEMPTY: rmdir node_modules/.vitest-cache`, a startup race, not a test failure); `pnpm --filter frontend test` alone green (150 files, 2071 tests); a repeated `make check` is clean.

## Plan

0. Start, baseline, this file.
1. Audit of existing pages (Make, pnpm, architecture, frontend, reviews) against the review.
2. Make and pnpm guides: shorten `getting-started`, move Docker sections out, distinguish first install / daily loop / production build for `shared`.
3. Architecture: "where do I put code" map, `backend/architecture`, `frontend/architecture`.
4. Record the architecture reviews with a status per priority.
5. Both locales, sidebar, links.
6. Verification: `pnpm docs:build && pnpm docs:verify`, `make check`, both setup paths by hand.
7. PR to `dev`, archive move, state folder removed in the last commit.

## Evidence of Completion

- `make check` exit 0 on the branch head: landing 103, frontend 2071 (150 files), backend 4593 (330 files), shared 257 tests, 0 failed.
- `pnpm docs:build && pnpm docs:verify`: all checks passed (both locales, twins, sidebar, links).
- PG and Redis suites not run: no code, schema or migration changed (documentation only).
- Golden path by hand, two paths, each in a temporary project outside the checkout (ports of PostgreSQL, Redis, S3 and Mailpit moved because another project held the defaults; containers and volumes removed after):
    - Make: `make new-project NAME=acme-make PROFILE=base`, `make first-run` (exit 0), `make dev`; `/api/ping` 200, frontend 200, curl scenario from the quick start: login, `main/init` with the user, logout, `401` after logout.
    - pnpm: `pnpm new-project --name acme-pnpm --profile base`, `pnpm install`, `node scripts/env-init.mjs`, `pnpm build:shared`, `pnpm services:up`, `db:create`, `db:migrate`, `db:seed --demo`, `pnpm dev`; `/api/ping` 200, through the Vite proxy 200, the same login, logout, `401`.
    - The checkout was clean after both runs (`git status`).

## Notes for Next Session

- P1 items of the architecture review (production-mode consistency, CSRF policy for cookie sessions, executed and skipped test counts in the summary) are code changes; they are not registered yet. The status table in `docs/plan/template-architecture-security-dx-review.md` names them.
- `make new-project` prints `make setup, make services-up, …` as next steps while the guides use `make first-run`; both work.
