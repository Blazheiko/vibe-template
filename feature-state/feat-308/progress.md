# feat-308: a stale request's 401 overwrites the fresh session cookie after a password change

Branch: `fix/feat-308-simplify` (from main 89adef8a) · Plan:
`docs/plan/password-change-cookie-race-plan.md` · Status: simplification, ready for review

## Root cause

`RequestSession.restore` turned a request whose stored-session cookie no longer opened (revoked
by a rotated `users.session_token`, or its Redis record deleted) into a new anonymous session and
issued its cookie in the same answer. During a password change the browser's own parallel
request (CI run 46572207041: `GET /api/notifications/unread-count`) was sent with the old cookie,
reached the server after the rotation, and its 401 carried `Set-Cookie: uapi=anon-v1…`, which
arrived after the renewed cookie and signed the browser out.

## What is on main already

- #968: a first fix with a `session_replaced` marker (replaced by #969).
- #969: the backend rule. A dead stored cookie gets an anonymous cookie only from `GET main/init`
  (route option `sessionBootstrap: true`), when the request stores anonymous state (OAuth or
  passkey start), or when it signs in or out itself; elsewhere the answer sets no cookie and
  carries no CSRF token. It also added client-side ordering of main/init against session
  replacements in `base-api.ts`.
- #970: more client ordering (`signsIn`, bounded waits, replacement counter) and a backend
  change that removed the token whenever a cookie was held back before sending.
- #971: a sign-out answered `session_renewed` (sent during a password change) is sent again from
  the renewed session; renewed on every repeat → `kept`, never `left` (`useSessionLifecycle.ts`).
- #972 (closed): moved the client ordering to per-request timeouts plus backend fixes.

## This branch: simplification and why

The client ordering grew through three review rounds (trackers, waits, timeouts, a `signsIn`
marking on six calls) to close one narrow race: a main/init in flight exactly while the session
is replaced. It could not close it across tabs anyway. The owner chose to drop it and accept that
race as a documented limit; the backend rule already fixes the reported bug (the CI race).

Removed (client, back to main before #968 for these files):

- `packages/frontend/src/utils/base-api.ts`: +35 / −165 (replacement and init trackers,
  `startInit`, `sendReplacing`, `withTimeout`, `replacementTimeoutMs`, `signsIn`, the
  folded `request` layer back to `request` → `requestOnce`; the renewal logic of feat-233/234 as
  it was)
- `packages/frontend/src/utils/api.ts`: +6 / −10 (`signsIn` markings)
- `packages/frontend/src/utils/__tests__/base-api-session-renewal.spec.ts`: −240 (ordering tests)
- `packages/frontend/src/utils/__tests__/api-path.spec.ts`: −22 (`signsIn` test)

Kept:

- The #969 backend rule and its tests (PG HTTP tests, unit and Redis tests).
- The #971 sign-out fix and its tests; one base-api test (+30) re-added that pins what it relies
  on with the restored renewal logic: a logout's 401 during a password change is
  `session_renewed` once the renewal answers.
- Carried over from #972, backend only: `request-session.ts` +16 / −7,
  `session-before-send.spec.ts` +16 / −1. A failed pre-send check (Redis) holds back only the
  cookie and keeps the CSRF token; the token is removed only when the session is really gone or
  replaced (`holdBackDeadSession`); withholding for a dead stored cookie is decided in `restore`,
  before `attachCsrfToken`; no dead `cookieWithheld` write.
- Docs (`documentation/{,en/}backend/auth.md`): the feat-308 paragraph matches the code, plus a
  "Known limit" warning.

## Known limit

A `main/init` in flight exactly while the session is replaced (a password change, ending the other
sessions, a sign-in or a sign-out) still gets an anonymous cookie, since main/init is the session
bootstrap, and that cookie can land over the new session's. This happens in another tab of the
same browser, and on the same page too: when the page's session state is `diverged` or
`reconciling` while a password change (or another replacement) is in flight, its `refreshSession`
asks main/init, and the page may then also treat the user as signed out (the behaviour before
feat-308, unchanged). The user then has to sign in again. A server-side guard would close it,
across tabs too: a marker on the replaced session, checked before `main/init`
(`sessionBootstrap`) issues its anonymous cookie. It is not implemented here.

Review of PR #973: the docs no longer claim the page never treats the user as signed out after a
renewal; the failed-check tests now assert the CSRF token is kept on the anonymous-promotion and
anonymous-refresh paths too; `holdBackCookie()` / `holdBackDeadSession()` split in
`request-session.ts`.

## Evidence of Completion

Local, 2026-12-01, macOS, own databases (PG tests: throwaway `vibe_test_*` from `PG_TEST_URL`;
Redis tests: own key prefix).

- `make check`: exit 0. backend 4001 tests, frontend 1791, shared 162, api-playground 115,
  landing 103, documentation 26, root 30. (A first run had one timer test stall for 243 s on a
  machine stall; that spec rerun alone 132/132, then the whole `make check` again: exit 0.)
- `make test-pg`: 72 files, **731 passed, 0 skipped**.
- `make test-redis`: 22 files, **231 passed, 0 skipped**.
- e2e-live password-change tests (the CI test and the deterministic race test, which relies only
  on the backend rule), 4 runs × `--repeat-each=5`: **40/40 passed**. session-revocation (incl.
  the #971 sign-out test), mfa-continuation, sign-in-redirect, passkeys, ws-close-after-logout,
  active-sessions: **20/20 passed**.
- `pnpm --filter frontend test:e2e`: 265 passed, 4 failed (the known Firefox specs that cannot
  launch on this machine).
- `pnpm docs:build && pnpm docs:verify`: passed. `pnpm format:check`: clean after the final commit.

Golden path (e2e-live): sign in, open /account, change the password while another request of the
page is in flight with the old cookie; that request gets 401 without a `Set-Cookie`, the browser
stays signed in; a sign-out sent during the change ends the renewed session too.

## Notes for Next Session

- `--repeat-each` above ~10 on e2e-live specs that create accounts hits the 10/min auth route
  limit (device addresses repeat when a worker restarts); x20 evidence is 4 runs × 5 repeats.
- The local `vibe_e2e_live` database accumulates accounts across runs; past 100 the admin list
  pages and `account-profile.spec.ts:174` cannot find USER_1 (CI starts empty).
