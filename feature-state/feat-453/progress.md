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

(to fill)

## Notes for Next Session

(to fill)
