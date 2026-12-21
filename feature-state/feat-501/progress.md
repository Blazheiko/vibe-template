# feat-501 — Docs workflow watches verify-skills, drop the deployed-copies OAuth warning

## State

Branch from origin/dev at b9ec83b6. First ./init.sh hit the known feat-461 flake (one 400 in upload-limits.transport.spec.ts, 20 parallel uploads); the rerun was green.

## Plan

1. Add `scripts/verify-skills.mjs` to `docs_paths` in `.github/workflows/docs.yml`.
2. Remove the "already deployed copies" warning from `documentation/backend/oauth.md` and `documentation/en/backend/oauth.md`.
3. `make check`, `pnpm docs:build && pnpm docs:verify`.

## Evidence of Completion

- `make check`: clean. backend 4729/4729 (341 files), frontend 2177/2177 (161 files), landing 103/103, shared 194/194, documentation 70/70, root scripts 362/362.
- `pnpm docs:build && pnpm docs:verify`: `verify-content: all checks passed`, `verify-dist: all checks passed`.
- By hand: `docs.yml` `docs_paths` lists `scripts/verify-skills.mjs` (shared by `pull_request` and `push` through the anchor); both `oauth.md` locales go from the claim bullet straight to "Managing sign-in methods", no page links to the removed block.
- Not run: `gh workflow run docs.yml` (only the `paths` filter changed, and `workflow_dispatch` ignores `paths`, so a manual run cannot show it); PG/Redis/e2e are out of scope (no code).
