# feat-336 — mobile-layout support e2e does not depend on a backend on port 3000

## State

Implementation done, ready for review.

## Cause

`e2e/mobile-layout.spec.ts` "support input stays visible above bottom browser UI" mocked only `main/init`, `main/update-ws-token` and `support/chat/history`. Every other `/api` request went through the dev-server proxy to `127.0.0.1:3000`. With nothing listening there the proxy failed and the test passed; with a local backend running, `GET /api/push-subscriptions` answered 401, the app signed the mocked user out and `/support` showed the sign-in modal (`.support-input` not found). Logged in the failing run: `200 main/init, 401 push-subscriptions, 200 update-ws-token, 200 oauth/providers, 200 sentry envelope`.

## Files modified

- `packages/frontend/e2e/mobile-layout.spec.ts` — `beforeEach` registers a catch-all `**/api/**` that aborts with `connectionrefused` (as if no backend listened); the routes a test registers later take precedence. Covers both tests of the file.

## Evidence of Completion

- With a local backend listening on port 3000 (before: 3 failed on chromium / webkit / Mobile Safari): `playwright test e2e/mobile-layout.spec.ts --project=chromium --project=webkit --project="Mobile Safari"` 6 passed.
- Independence of port 3000: with the fix, the API requests of the run (chromium) are the three mocks (200) and aborted ones only (`main/init` of the registration test, `push-subscriptions`, `notifications/unread-count`, `auth/oauth/providers` ×2, sentry envelope ×2); none reaches the proxy, so the result is the same without a backend. Not run with port 3000 empty: the suite reuses the running dev server on 5173, which proxies to the developer's backend.
- `make check`: exit 0. Tests: backend 4130 passed, frontend 1871, shared 168, landing 103, api-playground 122, scripts 133, documentation 26.
- `pnpm --filter frontend test:e2e`: 270 passed, 4 failed — Firefox launch only (`Could not find profile folder`, local Playwright Firefox install, same on `dev`): `[firefox] mobile-layout` ×2, `[firefox] vue.spec.ts`, `[mock] install-app-firefox.spec.ts`.
- Manual verification: not applicable (test-only change).

## Notes for Next Session

After review: merge into `dev`, then "Mark feat-336 done".
