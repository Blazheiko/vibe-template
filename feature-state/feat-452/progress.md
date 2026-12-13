# feat-452: Sync documentation with backend/package structure and add drift checks

- **Branch:** `docs/feat-452-sync-docs-with-code`
- **Status:** `review`

## Summary of Changes

1. **Backend overview & README:**
    - Rewrote `documentation/backend/index.md` and `documentation/en/backend/index.md` directory tree and `src` structure table to match the actual `packages/backend/src/` layout (`app/{features,modules,shared,http,realtime,scheduler,ports,start}`, `vendor/{start,routing,validation,scheduler,utils,contracts,constants,types}`, `database/modules/`, `test-support/factories/`).
    - Fixed `routes/http-routes.ts` → `app/http/http-routes.ts`, added `@simplewebauthn/server` to the stack table, and updated the build config reference to `tsconfig.build.json`.
    - Updated `packages/backend/README.md` (`database/modules/`, `@simplewebauthn/server`, `@sentry/node`, S3/SeaweedFS).
2. **Factual fixes (both locales):**
    - `backend/scheduler.md`: fixed broken example import `../job.js` → `#vendor/scheduler/job.js` and link text `expired-rows.ts` → `expired-rows-repository.ts`.
    - `backend/configuration.md`: moved 12 misplaced MFA/WebAuthn/OAuth variables out of the `throttle-policies.ts` Redis table into a dedicated MFA & WebAuthn section (`config/mfa.ts`, `config/webauthn.ts`) and the `OAuth` table (`config/oauth.ts`).
    - `guide/your-project.md`: replaced nonexistent `packages/frontend/src/assets/base.css`, `main.css` with `packages/frontend/src/styles.css` and `packages/frontend/src/modules/themes/palettes.css`.
    - `guide/how-backend-works.md`, `backend/validation.md`, `backend/testing.md`: removed stale mentions of the deleted HTTP/WS schema registry.
3. **Reference & package overviews (both locales):**
    - `reference/make.md`: added `template-add`, `user-mfa-reset`, `mfa-keys` and updated the `ARGS` target list.
    - `reference/scripts.md`: added missing root (`push:vapid`, `mfa:keys`, `new-project`, `modules:check`, `template:add`) and backend (`mfa:keys`, `job:run`) scripts; synced `typecheck` and backend `build` commands.
    - `shared/index.md`, `frontend/index.md`, `guide/project-structure.md`, `backend/database.md`: added missing `shared` exports (`./brand`, `./access`, `./audit`, `./mfa`, `./notifications`), `frontend` stack (`@simplewebauthn/browser`, `qrcode`) and `src/{modules,styles.css,theme-boot.ts}`, `test-support/`, `db:check-drift`, `user:set-role` CLI for first admin, and unified local S3 mentions (`SeaweedFS`).
4. **Automated drift verification:**
    - Added `documentation/scripts/verify/doc-drift.mjs` and `documentation/scripts/verify/doc-drift.test.mjs` (10 tests: 5 unit tests on fixtures + 5 repository checks across UK and EN locales, skipped in generated projects via `isGeneratedProject`).
5. **New-project creation docs & review follow-up (both locales):**
    - `guide/getting-started.md`: added both new-project creation flows (`make new-project NAME=... PROFILE=base|full` from template checkout and GitHub "Use this template" + `ARGS=--in-place`) to section 1, and fixed the broken closing `:::` fence before the Windows WSL2 note.
    - `index.md`, `guide/introduction.md`, `reference/make.md`, `reference/scripts.md`: aligned project-creation guidance with both flows (`make new-project` + `--in-place`), added `new-project` to homepage "Where to start", and removed stale "six pages" count in `introduction.md`.
    - `backend/modules.md`: updated `full` profile list (`ai`, `support`, `oauth`, `pwa`, `push`, `sentry`, `themes`), `requires` (`push` → `["pwa"]`), and tableless modules (`pwa`, `sentry`, `themes`).
6. **Second-pass audit fixes (both locales):**
    - `backend/testing.md`: removed deleted barrels (`repositories/index.ts`, `transformers/index.ts`) from the `coverage.exclude` description.
    - `backend/account.md`: updated `::: warning План` / `Plan` to reflect that the admin audit log (`/admin/audit-log`) is already implemented.
    - `guide/workflow.md`: added `verify-modules` to the `make check` step lists.
    - `guide/new-project.md`, `guide/template-add.md`, `guide/your-project.md`: fixed duplicate `order: 70` / `7.` numbering in the `first-day` sidebar (`8.`, `9.`, `10.`) and removed leading indent before closing `:::` fences.
    - `guide/getting-started.md`, `backend/configuration.md`, `backend/websocket.md`, `index.md`: pinned `seaweedfs:4.50` / `mailpit:v1.31.1` image tags, added `APP_PORT` and `LANDING_PORT`, documented `GET /api/admin/history-online`, and updated `POST /avatar/upload` from `(S3/MinIO)` to `(S3)`.

## Evidence of Completion

- **Baseline:** `./init.sh` exit 0 before edits.
- **`make check`:** exit 0 (`build:shared`, `verify-makefile` 63 targets OK, `verify-compose`, `verify-modules` 7 manifests OK, `format:check`, `typecheck`, `lint`, `check-bundle-graph`, `check-cold-start`, `check-migration-drift`, `test`: backend 4417 passed, frontend 2063 passed, documentation 51 passed, scripts 248 passed, shared and landing passed).
- **`pnpm docs:build && pnpm docs:verify`:** exit 0 (`verify-dist: all checks passed`).
- **`pnpm --filter documentation test`:** 51 passed, 0 failed, 0 skipped.
- **Not run (out of scope — documentation and doc-verification scripts only):** `test:e2e`, `test:pg`, `test:redis`.
- **Golden path checked by hand:** inspected built HTML for `backend/index.html`, `en/backend/index.html`, `backend/configuration.html`, `en/backend/configuration.html`, `backend/scheduler.html`, and `en/backend/scheduler.html` to verify the updated directory tree, new MFA/WebAuthn config section, `#vendor/scheduler/job.js` import, and absence of stale paths (`validators.ts`, `ws-admin-guard`, `../job.js`).
