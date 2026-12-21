# feat-501 — Docs workflow watches verify-skills, drop the deployed-copies OAuth warning

## State

Branch from origin/dev at b9ec83b6.

## Plan

1. Add `scripts/verify-skills.mjs` to `docs_paths` in `.github/workflows/docs.yml`.
2. Remove the "already deployed copies" warning from `documentation/backend/oauth.md` and `documentation/en/backend/oauth.md`.
3. `make check`, `pnpm docs:build && pnpm docs:verify`.

## Evidence of Completion

Pending verification.
