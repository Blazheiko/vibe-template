# feat-308: a stale request's 401 overwrites the fresh session cookie after a password change

Branch: `fix/password-change-cookie-race` · Plan: `docs/plan/password-change-cookie-race-plan.md`
(registry PR #967) · Status: fourth-round review fixes (follow-ups to merged PRs #968, #969, #970)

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

## Fix and why (after the review of PR #968)

PR #968 (merged) held the cookie back with a `session_replaced:<id>` marker. The review found it
could swallow the cookie of an OAuth/passkey start after a lost answer, mark a session whose
deletion was deferred, hand out the phantom session's CSRF token, duplicate the anonymous
superseded marker and add Redis round trips. The follow-up replaces it with a simpler rule
(review finding 7):

- **Backend rule.** A request whose stored session cookie no longer opens (revoked, deleted,
  past its age) goes on as a new anonymous session, but that session's cookie is sent only by the
  session bootstrap (`GET main/init`, route option `sessionBootstrap: true`) or when the request
  stores anonymous state (`storeAnonymous` sets the cookie of its record: OAuth and passkey
  starts). Any cookie the request sets itself (sign-in, sign-out) also clears the hold. No marker,
  no TTL, no Redis read or write; nothing is decided by a check that can fail.
- **No phantom token.** `session.isCookieWithheld()`; `session_web`'s `attachCsrfToken` hands out
  no CSRF token for such a session (the browser never gets it), so `base-api` records none.
- **Why it holds for the client flows.** Another browser after a password change or logout-all,
  and a browser that lost the replacing answer: its 401 has no cookie or token; App.vue
  `onUnauthorized` goes to /login; the sign-in POST passes the session gate, and its stale token
  meets `csrf_guard` (403 `token_mismatch`), so base-api reads `main/init` (anonymous cookie +
  token) and sends again; a page load reads `main/init` first. The MFA lost-answer continuation
  (feat-257) and OAuth start after a lost answer are PG-tested.
- **Client closes the main/init race (finding 4).** `base-api` treats a request with
  `renewsSession` or `sessionAfter: 'anonymous'` (change-password, revoke-others, logout,
  logout-all, recovery finish) as a session replacement: while it is being sent, no `main/init`
  goes out (the refresh and the app's own init wait), and it first waits for any `main/init`
  already in flight. Residual (documented): two tabs of one browser, a `main/init` of one in flight
  while the other replaces the session.
- **Security property kept.** The old session is still revoked (401); other browsers get a working
  anonymous session from `main/init` and can sign in; first visits and valid anonymous cookies are
  unchanged. `session_web` / `csrf_guard` stay per route group.

Review findings: 1 fixed (stored anonymous state keeps its cookie; records are only written with
their cookie, so none are orphaned); 2, 5, 6, 8 moot (no marker); 3 fixed (no token for a
withheld session); 4 fixed in the client for one page, residual between tabs documented; 7 adopted.

## Fourth round (review of PR #970)

Design (2+4): every request that replaces the session (`signsIn`, `renewsSession`, logout,
logout-all, recovery finish) gets its own fetch timeout (`replacementTimeoutMs`, 30 s), and the
app's main/init its own (`refreshTimeoutMs`, like the refresh). Both always settle, so main/init
and the refresh wait for a replacement fully, and a replacement waits fully for the main/init
requests already out; only the caller's abort ends a wait.

| #    | Finding                                                                | Outcome                                                                                                                                                                                                                                          |
| ---- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1    | sign-out answered `session_renewed` left the renewed session signed in | fixed first, own commit (e53238f9): `sendSignOut` sends it again from the renewed session; renewed on every repeat → `kept`, never `left`                                                                                                        |
| 2, 4 | startInit "send anyway" / refresh failing after the limit              | fixed by the design above                                                                                                                                                                                                                        |
| 3    | a failed pre-send check stripped the token of a healthy session        | fixed: check error → only the cookie is held back; the token goes only when the session is really gone or replaced                                                                                                                               |
| 5    | docs out of sync                                                       | fixed: auth.md paragraph rewritten (both locales), plus the `RequestSession.restore` sentence                                                                                                                                                    |
| 6    | already-aborted signal ignored                                         | fixed: `waitUnlessAborted` checks up front; startInit and sendReplacing too                                                                                                                                                                      |
| 7    | two wait helpers                                                       | fixed: `settledWithin` removed, `waitUnlessAborted` is the only one                                                                                                                                                                              |
| 8    | duplicated trackers                                                    | fixed: `createInFlightTracker()` for renewals and replacements                                                                                                                                                                                   |
| 9    | per-wait handlers                                                      | fixed: one shared `idle()` promise per busy period; every waited promise settles within its own timeout                                                                                                                                          |
| 10   | dead `cookieWithheld` write, top-level strip                           | fixed: withholding is decided in `restore` (before `attachCsrfToken`); the beforeSend strip is the guarded fallback for checks that can only run before sending; tokens travel only as top-level `csrfToken`, and only this session's is removed |

The new e2e-live test for finding 1 passes; in the live flow the late logout most likely meets
`csrf_guard` (403 `token_mismatch`), which base-api already refreshes and retries, so it guards
the outcome rather than the `session_renewed` branch (covered by unit tests).

## Third round (review of PR #969)

| #    | Finding                                                     | Outcome                                                                                                                                                                 |
| ---- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | gap between the replacement check and registering main/init | fixed: `startInit` checks `replacementsInFlight` and registers the request in one synchronous step, re-checking after every wait                                        |
| 2    | unbounded refresh wait                                      | fixed: bounded by `refreshTimeoutMs`; a refresh still waiting counts as failed (`session_unverified`)                                                                   |
| 3    | unbounded replacement wait, no abort, renewal counter held  | fixed: the wait for main/init is bounded and honours `signal` (an aborted sign-out is never sent); the renewal counter is held only while the renewal is sent           |
| 4    | sign-in not ordered                                         | fixed: new `signsIn` option on login, both registrations, the second step, passkey sign-in and OAuth link confirm                                                       |
| 5    | held-back cookie keeps its token                            | fixed: every hold-back in `beforeSend` (`holdBackCookie`) also drops the session's CSRF token from the answer and marks the cookie withheld                             |
| 6, 7 | sign-outs changed the renewal semantics                     | fixed: a separate replacements counter; the stale-401 and token_mismatch waits are renewal-only again (a sign-out sent during a password change gets `session_renewed`) |
| 8    | repeated init condition                                     | fixed: `isInit` reused                                                                                                                                                  |
| 9    | dead `request` layer                                        | fixed: folded into one `request` with an updated comment                                                                                                                |

Not reproduced by a test: the microtask gap of finding 1 (a regression test with a sign-out started
from the previous one's settlement passes on both versions); the fix is structural.

## Other rotations checked

| Rotation                                           | Replaces this browser's session?                | Covered                                                      |
| -------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------ |
| Password change, end the other sessions            | yes, renewal                                    | backend rule + client serialization (PG tests, e2e-live)     |
| Logout, logout-all, recovery finish                | yes, to anonymous                               | backend rule + client serialization (PG test, base-api spec) |
| Sign-in (password, OAuth, passkey, MFA activation) | yes, from anonymous/other                       | backend rule                                                 |
| Step-up (`auth/reauth`)                            | no: auth state updated in place, same cookie    | n/a                                                          |
| Email verification                                 | no session change, no token rotation            | n/a                                                          |
| Password reset by mail                             | signs every browser out                         | they recover through `main/init`                             |
| Admin MFA reset, account claim                     | another user's token / sign-in via `auth.login` | not this browser / sign-in                                   |

## Files

- packages/backend/src/vendor/utils/session/request-session.ts: the withheld cookie and `isCookieWithheld`
- packages/backend/src/vendor/utils/middlewares/ws/session-web.ts: no CSRF token for a withheld session
- packages/backend/src/vendor/types/types.d.ts, vendor/start/router.ts, vendor/start/server.ts, app/routes/http-routes.ts: route option `sessionBootstrap` on `main/init`
- packages/frontend/src/utils/base-api.ts: `replacesSession`, `sendReplacing`, `afterReplacements`, `trackInit`
- Tests: session-revocation-http.pg.test.ts (6 feat-308 tests), session-before-send.spec.ts, session-revocation.spec.ts, session-store.redis.test.ts, base-api-session-renewal.spec.ts (3 new), e2e-live/session-revocation.spec.ts
- documentation/backend/auth.md, documentation/en/backend/auth.md

## Evidence of Completion

### Fourth round (review of PR #970), 2026-12-01

- RED first: 3 new useSessionLifecycle tests (a renewed sign-out sent again; renewed on every
  repeat → kept; recovery finish), 2 new base-api tests (a refresh waits for a slow replacement
  past the refresh limit; a hanging replacement times out by itself), 1 new backend test (a failed
  refresh check keeps the token).
- `make check`: exit 0. backend 4001 tests, frontend 1805, shared 162, api-playground 115,
  landing 103, documentation 26, root 30.
- `make test-pg`: 72 files, 730 passed + 1 test that stalled for 1024 s (machine stall, as in the
  third round); its file rerun alone: 12/12 passed. `make test-redis`: 22 files, **231 passed,
  0 skipped**.
- e2e-live password-change tests, 4 runs × `--repeat-each=5`: **40/40 passed**; the new
  sign-out test 3/3; session-revocation, mfa-continuation, sign-in-redirect, passkeys,
  ws-close-after-logout, active-sessions: 20/20 passed.
- `pnpm --filter frontend test:e2e`: 265 passed, 4 failed (the known Firefox specs).
- `pnpm docs:build && pnpm docs:verify`: passed. `pnpm format:check`: clean after the final commit.

### Third round (review of PR #969), 2026-12-01

- RED first: 6 new base-api tests failed (refresh past its limit, sign-out past its limit, aborted
  sign-out, a 401 held up by a waiting password change, main/init during a sign-in, a sign-out's
  401 during a password change) and 2 new backend unit tests (token kept with a held-back cookie);
  the api-path test failed until the sign-in calls were marked.
- `make check`: exit 0. backend 4000 tests, frontend 1799, shared 162, api-playground 115,
  landing 103, documentation 26, root 30.
- `make test-pg`: 72 files, **731 passed, 0 skipped** (a first run during the machine stall timed out in 3 files; rerun green). `make test-redis`: 22 files, **231 passed, 0 skipped**.
- e2e-live password-change tests, 4 runs × `--repeat-each=5`: 40/40 passed. (A first fourth run
  failed 3 tests with 10-17 min durations against a 60 s test timeout, at the same time as a PG test
  hung for 591 s: the machine stalled; rerun green.) session-revocation, mfa-continuation,
  sign-in-redirect, passkeys, ws-close-after-logout, active-sessions: 19/19 passed.
- `pnpm --filter frontend test:e2e`: 265 passed, 4 failed (the known Firefox specs).
- `pnpm docs:build && pnpm docs:verify`: passed. `pnpm format:check`: clean after the final commit.

### Follow-up (review of PR #968), 2026-12-01

- RED first: "a late 401 to the replaced cookie carries no CSRF token" failed on the marker
  version (the phantom token in the body); the 3 new base-api tests failed (main/init sent during
  a logout, a logout sent during a main/init, a refresh during a password change). The OAuth-start
  test was written first too, but its first run failed on `fetch` following the 302 (fixed with
  `redirect: 'manual'`), so it was not seen red for the cookie itself.
- `make check`: exit 0. backend 3997 tests, frontend 1790, shared 162, api-playground 115,
  landing 103, documentation 26, root 30.
- `make test-pg`: 72 files, **731 passed, 0 skipped**. `make test-redis`: 22 files,
  **231 passed, 0 skipped**.
- e2e-live password-change tests, 4 runs × `--repeat-each=5`: **40/40 passed**; then
  session-revocation, mfa-continuation, sign-in-redirect, ws-close-after-logout and
  active-sessions specs: 16/16 passed.
- `pnpm --filter frontend test:e2e`: 265 passed, 4 failed (the known Firefox specs that cannot launch here).
- `pnpm docs:build && pnpm docs:verify`: passed. `pnpm format:check`: clean after the final commit.

### First round (PR #968)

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
