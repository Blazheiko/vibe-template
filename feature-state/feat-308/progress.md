# feat-308: a stale request's 401 overwrites the fresh session cookie after a password change

Branch: `fix/password-change-cookie-race` · Plan: `docs/plan/password-change-cookie-race-plan.md`
(registry PR #967) · Status: ready for review

## Root cause

`RequestSession.restore` (packages/backend/src/vendor/utils/session/request-session.ts) turns a
request whose stored-session cookie no longer opens (revoked by a rotated `users.session_token`,
or its Redis record deleted) into a new anonymous session and issues its `anon-v1` cookie in the
same response. During a password change the browser's own parallel request (in CI run
46572207041: `GET /api/notifications/unread-count`) was sent with the old cookie, reached the
server after the rotation, and its 401 carried `Set-Cookie: uapi=anon-v1…`. It arrived after the
`change-password` answer (`Set-Cookie: uapi=<renewed session>`) and overwrote it: the browser that
changed the password was signed out. Nothing checked whether the presented session had been
replaced _for this same browser_: the pre-send checks (`beforeSend`) only covered cookie
refreshes of sessions that still existed and anonymous cookie-held sessions.

## Fix (backend) and why

- A request that replaces the session it presented with a new one for the same browser leaves a
  `session_replaced:<sessionId>` marker (15 min) before deleting it: `destroyReplaced` (sign-in,
  MFA activation, the renewal after a password change and after "end the other sessions"),
  `logout`, `logoutAll`. Best effort: a failed write is logged, the replacement goes on.
- A request that presented a stored session which no longer opens schedules a `beforeSend`
  check; when the marker exists the response's anonymous cookie is dropped (the 401 stands). A
  failed check drops the cookie too, as the other pre-send checks do. A request that itself signed
  in or out keeps its cookie.
- Exception: routes marked `sessionBootstrap: true` (only `GET main/init`) always get the
  anonymous cookie. A browser that lost the replacing answer still holds the replaced cookie and
  must get a working session to sign in with; the client reads `main/init` before it signs a
  request (the feat-257 MFA continuation tests exercise exactly this). A first version held the
  cookie back by a 30 s time window instead; it broke those lost-answer tests, so it was dropped.
- Security property kept: the replaced session is still revoked (401). Another browser's revoked
  session is never marked, so it gets its anonymous cookie and CSRF token as before and can sign
  in again; real anonymous visitors are unaffected (no stored cookie presented).
- Why backend, not a client request queue: the cookie jar is overwritten by the HTTP layer, so a
  client can only avoid it by never having a request in flight during any rotation in any tab.
  The client already treats such a 401 as stale (feat-233 Р9, `renewedFrom`); only the cookie was
  wrong. `session_web` / `csrf_guard` stay per route group; nothing is wired globally.
- Residual risk (documented): a `main/init` itself in flight during the replacement.

## Other rotations checked

| Rotation                                                  | Replaces this browser's session?                                    | Covered                                                                      |
| --------------------------------------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Password change (`auth/change-password`)                  | yes, renewal via `auth.login` inherit                               | marker in `destroyReplaced` (PG test + e2e-live)                             |
| End the other sessions (`account/sessions/revoke-others`) | yes, renewal                                                        | marker in `destroyReplaced` (PG test)                                        |
| Logout-all                                                | yes, to anonymous                                                   | marker in `logoutAll` (PG test: the caller's new anonymous CSRF still works) |
| Logout                                                    | yes, to anonymous                                                   | marker in `logout` (unit test)                                               |
| Sign-in (password, OAuth, passkey, MFA activation)        | yes, from anonymous/other                                           | marker in `destroyReplaced`                                                  |
| Step-up (`auth/reauth`)                                   | no: updates the auth state in place, same cookie                    | n/a                                                                          |
| Email verification                                        | no session change, no token rotation                                | n/a                                                                          |
| Password reset by mail                                    | rotates the token but signs nothing in: every browser is signed out | no marker, browsers get anonymous cookies (intended)                         |
| Admin MFA reset, account claim                            | rotate another user's token / sign-in via `auth.login`              | not this browser / covered by sign-in                                        |

## Files

- packages/backend/src/vendor/utils/session/request-session.ts: marker writes, `beforeSend` hold-back
- packages/backend/src/vendor/utils/session/redis-session-storage.ts: `markSessionReplaced`, `sessionReplaced`
- packages/backend/src/vendor/types/types.d.ts, vendor/start/router.ts, vendor/start/server.ts: route option `sessionBootstrap` → `httpData.sessionBootstrap`
- packages/backend/src/app/routes/http-routes.ts: `main/init` marked `sessionBootstrap: true`
- Tests: app/services/auth/session-revocation-http.pg.test.ts (4 new), vendor/utils/session/session-before-send.spec.ts (6 new), session-revocation.spec.ts (mocks), app/middlewares/csrf-bootstrap.redis.test.ts (key count + marker), packages/frontend/e2e-live/session-revocation.spec.ts (deterministic race)
- documentation/backend/auth.md, documentation/en/backend/auth.md

## Evidence of Completion

Local, 2026-12-01, macOS, own databases (PG tests: throwaway `vibe_test_*` from `PG_TEST_URL`;
Redis tests: own key prefix).

- RED first: the 3 new PG HTTP race tests failed on the unfixed code with
  `expected 'uapi=YW5vbi12MS4…' to be undefined` (the anonymous cookie on the late 401); the new
  e2e-live test failed 3/3 (`whoAmI` → `null`: browser A signed out).
- `make check`: exit 0. backend 273 files / 3997 tests, frontend 127 / 1787, shared 162,
  api-playground 115, landing 103, documentation 26, root 30; all passed.
- `make test-pg` (PG_TEST_URL + REDIS_TEST_URL set): 72 files, **729 passed, 0 skipped**.
- `make test-redis` (REDIS_TEST_URL set): 22 files, **231 passed, 0 skipped**.
- e2e-live `session-revocation.spec.ts`, the two password-change tests (the existing one from the
  CI failure and the new deterministic race), `--repeat-each=5` × 4 runs: **40/40 passed**
  (20 each).
- `pnpm --filter frontend test:e2e:live` (all three configs): 44 passed, 2 failed, both unrelated:
  `account-profile.spec.ts:174` (USER_1 is not on the first page of /admin/users: the shared
  local `vibe_e2e_live` database holds 223 accounts after the repeat runs, the list shows ≤100;
  CI starts from an empty database) and `roles.spec.ts:105` (passed on rerun).
- `pnpm --filter frontend test:e2e`: 265 passed, 4 failed: the known Firefox specs that cannot
  launch on this machine (`vue.spec.ts`, 2× `mobile-layout.spec.ts`, `install-app-firefox.spec.ts`).
- `pnpm docs:build && pnpm docs:verify`: `verify-dist: all checks passed`.
- `pnpm format:check`: clean after the final commit.

Golden path (covered by the e2e-live test): sign in, open /account, change the password while
another request of the page is in flight with the old cookie; that request gets 401 without a
`Set-Cookie`, the browser stays signed in (API and page reload); the other browser is signed out
and can sign in with the new password.

## Notes for Next Session

- `--repeat-each` above ~10 on e2e-live specs that create accounts hits the 10/min auth route
  limit: `newBrowser`'s device counter restarts with each worker, so addresses repeat. Not related
  to this feature; the x20 evidence was gathered as 4 runs × 5 repeats.
