# feat-309 — UI polish review fixes, second round

Owner: Blazheiko. Branch: `fix/feat-309-ui-polish-review-2`. Registry PR #980 (merge c9a5a6df).

Source: the second implementation review of feat-293…feat-305 on main 23601b7b (after #965),
verdict REQUEST CHANGES, four findings.

## State

All four findings fixed with regression tests; each new test fails without its fix.

1. **High — support chat clear vs. queued sends.** `clearHistory()` emptied the list but left the
   local messages in `localSends`, so a message queued behind a history read was still handed over
   (`handOver()` returned true) and sent after the history was deleted. Now the deletion in flight
   gates `handOver()` like a history read; on success every local message added before it is
   forgotten (its `handOver()` returns false), and one added while the deletion runs stays and is
   sent after it. A failed deletion keeps the queue.
   Files: `packages/frontend/src/stores/support.ts`, `stores/__tests__/support.spec.ts`.
2. **Medium — notifications Back over a large gap.** A read again that did not reach the loaded
   list within `NOTIFICATIONS_GAP_PAGES` replaced the list and its cursor, losing the loaded tail
   (spec US 6). Now the head is shown above a gap marker («Показати пропущені»), the loaded tail
   and its cursor stay below it; `fillGap()` reads into the gap from above and closes it on
   reaching the tail. A later read again keeps or narrows the gap; a second unclosed gap keeps the
   part above the first one as the tail and continues the cursor into the old gap. «Лише
   непрочитані» and an account change still replace the list.
   Files: `stores/notifications.ts`, `views/NotificationsView.vue`, locales, both specs.
3. **Medium — invalid field focus ring contrast.** `ui-control.css` drew the focus ring of an
   invalid UiInput/UiSelect in `--danger-color` (2.70:1 in dark mode). The ring is `--focus-ring`
   now (3:1 on every surface by the Р15 pairs), the red border stays. `contrast.spec.ts` forbids a
   `--danger-color` ring in any `:focus` rule and checks the invalid-focus rule.
4. **Medium — MFA failure hid passkeys.** The Dashboard security card read TOTP and the passkey
   count from one `GET /account/mfa`. It now reads the passkeys from `GET /account/passkeys` with
   their own skeleton, error (`dashboard-security-passkeys-error`) and retry; the empty state needs
   both known. Mock e2e answers `account/passkeys`.

## Evidence of Completion

- `make check`: green (frontend 129 files / 1822 tests, backend 4001, shared 162, landing 103,
  api-playground 115, documentation 26).
- Focused: `vitest` support 21, notifications 32, NotificationsView 11, DashboardSecurityCard 14,
  contrast 311 — all passed; without the fixes: support 2, notifications 7, contrast 2 fail.
- `pnpm exec playwright test mock/dashboard.spec.ts --project=mock -g "security card"`: 2 passed.
- `pnpm --filter frontend test:e2e`: 266 passed, 5 failed: 4 Firefox specs that cannot launch on
  the dev machine (sandbox `Operation not permitted`, known) and `mock/install-app-webkit.spec.ts:12`
  (menu button timeout under full-suite load; `--repeat-each=3` of that file: 18 passed).
- `pnpm --filter frontend test:e2e:security`: 11 passed. The first CI run of E2E extra failed
  `csrf.spec.ts` "session lost in another tab" (pending 2): the dashboard's access re-read on
  `ws_ready` (GET account/profile, account/access) was cancelled by the move to /account, and a
  routed request cancelled that way reports no finish/fail event. `pendingApiRequests` now drops
  the requests of the previous document when the main frame loads a new one.
- Golden path (manual, via tests): support clear with a message queued → nothing sent; notifications
  re-read above a 120+ gap → tail kept, «Показати пропущені» fills it; invalid field focus → blue
  ring; dashboard with `/account/mfa` 503 → passkeys row still shown.

## Notes for Next Session

Open the implementation PR, wait for all CI jobs, merge, then the "Mark feat-309 done" PR.
