# feat-330 — progress

Spec: `docs/plan/typescript-hardening-2-spec.md` (feat-330). Branch `chore/feat-330-typing-debt`
from `origin/dev` @ `4dbe29c1` (registry with feat-330 `in_progress`, #1043).

## State

Complete and verified; ready for `review`.

## What changed

- **`NotificationItem.vue`:** no `as { device?: string; provider?: string }`; `params` are narrowed
  by `item.kind` (`new_sign_in` / `session_revoked` → device, `method_added` / `method_removed` →
  provider; any other kind fills the placeholders with `''`). `if` rather than `switch`, which
  `switch-exhaustiveness-check` would make list all 18 kinds.
- **`useAuditLogQuery.ts`:** no `as AuditAction[]` / `as AuditGroup` / `as AuditTargetType`. New
  `isAuditGroup` / `isAuditTargetType` next to `isAuditAction` in `shared/audit` (sets built from
  the catalog arrays, no cast); a value outside the catalog from a hand-edited URL is dropped,
  not sent. `accountScopeQuery` uses the guard instead of `as AuditGroup`.
- **`frontend/src/env.d.ts`:** the unused `SpeechRecognition` declarations are removed (no
  reference anywhere in the frontend).
- **`isValidEntityId(value: string): value is EntityId`** (`shared/brand`, a constructor module
  under feat-327).
- **vendor:** `CookieSameSite = 'Strict' | 'Lax' | 'None'` for `Cookie.sameSite`,
  `CookieOptions.sameSite` and the `deleteCookie` options; the cookie configs say
  `'Lax' as const`. `UserConnection` no longer `extends Record<string, unknown>`; `timeStart` and
  `sessionTouchedAt` are `UnixMs` (`nowUnixMs()` at upgrade; `touchSessionFromWs(…, now: UnixMs)`).
- Fallout of dropping the index signature, fixed without casts: the uWS behaviour is
  `server.ws<UserConnection>(…)` (the three `ws as MyWebSocket` used to compile only through the
  index signature; now they assert only `id`), the upgrade data is typed `UserConnection` (the
  `UserData = Record<string, unknown>` alias is gone), a test fixture lost a stray `token` field.

## Evidence of Completion

- Red first: the new `AdminAuditLogView.spec.ts` case ("drops values of the URL that are not in
  the catalog") failed against the old `useAuditLogQuery` (`Tests 1 failed | 11 passed (12)`) and
  passes now. Shared: a new guard test (`tests 39, pass 39` in `audit.test.js`).
- **`make check`** (2026-12-02): exit 0. lint 0 errors (3 pre-existing frontend warnings);
  `check-bundle-graph: 845 modules`; `/login max 131.6 KB (uk), budget 133.8 KB`; backend `Test
Files 275 passed (275)`, `Tests 4130 passed (4130)`; frontend `131 / 1871`; landing `6 / 103`;
  api-playground `11 / 120`; shared `tests 168, fail 0`; scripts `tests 121, pass 121, fail 0`.
- **`make test-pg`** (local pgvector:pg16, `REDIS_TEST_URL` db 15): `Test Files 72 passed (72)`,
  `Tests 731 passed (731)`, 0 skipped.
- **`make test-redis`** (db 15): `Test Files 22 passed (22)`, `Tests 257 passed (257)`, 0
  skipped.
- **Golden path:** no behaviour change for valid input; the WS upgrade, session touch and cookies
  are covered by the suites above. Docs: no page states the changed types.

## Notes for Next Session

- None: the next step is review and merge.
