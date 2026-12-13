# feat-452: Sync documentation with backend/package structure and add drift checks

- **Branch:** `docs/feat-452-sync-docs-with-code`
- **Status:** `in_progress`

## Plan

1. Baseline check (`./init.sh`).
2. Update `documentation/backend/index.md` and `documentation/en/backend/index.md` (directory tree, `src` structure table, stack, build command, `app/http/http-routes.ts` reference) and `packages/backend/README.md`.
3. Fix factual errors in both locales:
    - `backend/scheduler.md`: `#vendor/scheduler/job.js` import, `expired-rows-repository.ts` link text.
    - `backend/configuration.md`: separate MFA/WebAuthn/OAuth variables from the `throttle-policies.ts` Redis table, referencing `config/mfa.ts`, `config/webauthn.ts`, `config/oauth.ts`.
    - `guide/your-project.md`: replace nonexistent `assets/base.css`, `main.css` with `styles.css` and `modules/themes/palettes.css`.
    - `guide/how-backend-works.md`, `backend/validation.md`, `backend/testing.md`: remove stale schema-registry mentions.
4. Sync reference and overview pages in both locales:
    - `reference/make.md`: add `template-add`, `user-mfa-reset`, `mfa-keys` and update `ARGS` list.
    - `reference/scripts.md`: add missing root and backend scripts; fix `typecheck` and backend `build` commands.
    - `shared/index.md`, `frontend/index.md`, `guide/project-structure.md`, `backend/database.md`, and local S3 (`SeaweedFS`) mentions.
5. Add automated documentation drift verification (`documentation/scripts/verify/doc-drift.mjs` + `doc-drift.test.mjs`), skipped in generated projects via `isGeneratedProject`.
6. Run `make check`, `pnpm docs:build && pnpm docs:verify`, hand-verify built pages, and open PR to `dev`.

## Progress Log

- Created branch `docs/feat-452-sync-docs-with-code` from `origin/dev` and registered `feat-452` in `feature_list.json`.

## Evidence of Completion

_Pending verification._
