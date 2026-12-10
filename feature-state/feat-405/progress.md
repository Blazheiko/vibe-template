# feat-405 — Base ports for the oauth and push modules

Task list: docs/plan/template-simplification-f4-tasks.md (feat-405).

## State

- Done 2026-12-10. Backend ports in `app/ports` (slot `ports`), filled by the oauth and
  push-subscriptions features; sign-in-method routes and service in the oauth feature;
  `signInCapability` in `services/auth/sign-in-capability.ts`; `TokenTable` structural.
  Frontend slots `session-hooks`, `account-sign-in`, `account-settings`, `sign-in-options`,
  `notification-channels`. Push config check deferred to feat-407 (the `config` slot takes only a
  module entry).

## Evidence of Completion

- Baseline: `./init.sh` on a clean worktree of origin/dev 99770fb9: exit 0 (backend 4275,
  frontend 2041). (A first run in this worktree overlapped the edits and is not counted.)
- `make check`: exit 0 — backend 291 files / 4278 tests, frontend 2041, shared 171,
  api-playground 129, landing 103, documentation 34, scripts 231; 0 failed.
- `make test-pg` (pgvector/pgvector:1.0.0-pg16-trixie, PG_NO_VECTOR_TEST_URL on postgres:16):
  76 files, 737 passed, 0 skipped. `make test-redis` (redis:7-alpine): 22 files, 257 passed,
  0 skipped.
- `pnpm --filter frontend test:e2e`: 370 passed (Chromium projects); 82 failed, all Firefox
  projects: `browserType.launch: Failed to launch the browser process` (known, local).
- Golden path: no behaviour change; covered by the Chromium mock e2e (sign-in page with the
  provider buttons, account page sections incl. sign-in methods and push, sign-out) and the PG
  suites of claim, logout push record, MFA second step with a pending link, sign-in methods.

## Notes for Next Session

- feat-406: the oauth module takes over `features/oauth` (index.ts exports oauthPorts) and the
  interim frontend lines under the anchors (after the module blocks).
