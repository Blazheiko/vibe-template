# feat-306 — UI polish review fixes

Plan: `docs/plan/ui-polish-review-fixes.md` (on `main`). Integration branch
`feat/ui-polish-review-fixes`. The work came in four parts, each on its own branch merged into
the integration branch.

## Current state

All plan items (Major 1–9, Minor, Suggestions) are done in parts A, B and C. A code review of the
merged result found 8 more items; they are fixed on `ui-polish/306-review`. Next step: merge
`ui-polish/306-review` into `feat/ui-polish-review-fixes`, open the PR to `main`, run CI
(`quality`, `e2e`, `e2e-live`, `test-pg`, `test-redis`), then set `review`.

## Part A — behaviour, navigation, a11y (`ui-polish/306-a`)

- Notifications `mergeHead`: the `next` cursor moves down when the first page reaches below it
  (Major 1).
- `backForwardTracker` keeps a pending popstate when the router reports a cancelled navigation
  (Major 2).
- `hasOpenedInSession` drives the header's Offline / Reconnecting status; `socketGeneration` is
  unchanged (Major 3).
- `isSignInPage` and `normalizeRoutePath` in navigation-target.ts and App.vue; MenuButton uses
  `route.name` (Major 4).
- Main scroll: no polling (`watchContent`); a pointerdown on the scrollbar interrupts the
  restore. Recovery header: the logo leads to the account page, and there is no Back.
- SupportView guarded sending while the history loads (replaced by the review fix 3 below).
- The admin MFA reset notice sits above the table. Form a11y (`aria-describedby`, `role=alert`).
- Dashboard security card: one status. Cold-start rule for the header, menu and bell; a
  first-frame font-size test.

## Part B — styles, contrast, component look (`ui-polish/306-b`)

- Dead global modal, form and auth-button styles removed (Major 5). The account subcomponents use
  UiButton and UiInput and load account-sections.css (Major 6).
- `--on-accent` on accent buttons (Major 8). `--accent-text` and `--danger-text` for text, plus
  the new `--warning-text` and `--danger-hover` tokens, with contrast tests (Majors 7 and 9).
- Minor items: breakpoints at 767.98px, a 44px bell on phones, the admin focus ring, `select`
  font, reduced motion for the press and the typewriter. Suggestions: UiCard, UiPageHeader,
  UiButton danger hover.

## Part C — build, tests, documentation (`ui-polish/306-c`)

- `BUILD_TIMESTAMP` is a string. `readPalettes` requires a dark palette. The dev palette cache is
  dropped on unlink. The PWA images script has types. `pwa-images.spec` checks the badge.
- `e2e-csp` checks the Inter subsets. The documentation `custom.css` ocean is guarded by
  palette-consistency.spec. Docs (uk + en): roles-capabilities, make, scripts, caching-etag,
  getting-started.

## Review fixes (`ui-polish/306-review`)

1. **Reduced motion did not stop the press "squeeze"**: the `transform: none` under `reduce` lost
   to the later global `button:active` of the same specificity. The squeeze now lives only under
   `@media (prefers-reduced-motion: no-preference)`. Tests: design-tokens.spec (no `button:active`
   transform outside `no-preference`), and e2e auth-look.spec checks the computed transform of a
   pressed button under `reduce` and `no-preference`. The e2e test failed against the old CSS.
2. **The scroll restore watched only the first roots**: `watchContentOf(main, cb)` in
   main-scroll.ts uses a MutationObserver on the `.app-main` subtree and re-attaches a
   ResizeObserver to the current roots. It calls back when the scroll range
   (`scrollHeight - clientHeight`) changes. This covers a `v-if` root, a swapped root, and a
   fixed-height root with overflowing content. The 3 s cap and the user interrupt are unchanged.
   router/index.ts uses it.
3. **Support chat race**: the store tracks the optimistic messages whose send has not been
   answered (`unsent`; `settleMessage`, `isUnsent`, `whenHistoryLoaded`). A history read waits
   for the sends already on their way and keeps the messages added while it is in flight. A send
   waits for a read in flight before it goes out, so no message is dropped or doubled. The
   textarea is no longer disabled while the history loads.
4. **Clicks on padding or empty areas counted as scrollbar grabs**: a pointerdown on `.app-main`
   interrupts the restore only outside the box's client area (`left + clientLeft + clientWidth`,
   `top + clientTop + clientHeight`).
5. **"Reconnecting…" on the first connect after a re-sign-in**: `stopSocket()` sets
   `socketStopped`, and the next `websocketOpen()` resets `hasOpenedInSession`. "Offline" stays
   visible after a stop until then.
6. **A dev page load between `unlink` and `add` threw ENOENT**: productBranding marks the palette
   cache stale on change, unlink and add. A read that finds no file keeps the last good colours.
7. **Live regions created by `v-if` with their text**: the dashboard security card's
   `role=status` and the admin `mfa-reset-notice` stay mounted, and only their text changes. The
   e2e dashboard.spec now expects an empty status after loading.
8. **Dummy `resolveSignedInTarget` call**: the new `signedInHome(recovery)` in
   navigation-target.ts is used by header-model.ts, App.vue and `resolveSignedInTarget`.

Each fix has a test that failed first: a red unit test, plus a red e2e test for item 1.

### Files (review fixes)

packages/frontend: `src/styles.css`, `src/__tests__/design-tokens.spec.ts`,
`e2e/mock/auth-look.spec.ts`, `src/utils/main-scroll.ts`, `src/router/index.ts`,
`src/utils/__tests__/main-scroll.spec.ts`, `src/stores/support.ts`,
`src/composables/useSupportChat.ts`, `src/views/SupportView.vue`,
`src/views/__tests__/SupportView.spec.ts`, `src/composables/useWebSocketConnection.ts`,
`src/composables/README.md`, `src/composables/__tests__/useWebSocketConnection.spec.ts`,
`vite.product.ts`, `src/__tests__/vite-dev-cache.spec.ts`,
`src/components/dashboard/DashboardSecurityCard.vue`,
`src/components/dashboard/__tests__/DashboardSecurityCard.spec.ts`,
`src/views/admin/AdminUsersView.vue`, `src/views/admin/__tests__/AdminUsersView.spec.ts`,
`e2e/mock/dashboard.spec.ts`, `src/utils/navigation-target.ts`, `src/utils/header-model.ts`,
`src/App.vue`, `src/utils/__tests__/navigation-target.spec.ts`.

## Evidence of Completion

Earlier evidence for parts A, B and C is in their notes and logs: `feat-306-a-*.log`,
`feat-306-c-*.log`, and the part B notes. Final checks on `ui-polish/306-review`:

- `make check`: exit 0. Log: `SHARED/feat-306-review-check.log`.
    - frontend: 127 files / 1774 tests. backend: 273 / 3990. landing: 6 / 103.
      api-playground: 11 / 115. shared: 162.
    - Lint: 0 errors, 3 warnings, all pre-existing.
    - `check-cold-start`: /login max 131.6 KB (uk) against a 141.1 KB budget.
- `pnpm docs:build && pnpm docs:verify`: all checks passed.
- `pnpm --filter frontend test:e2e` (full, under the lock): 264 passed,
  4 failed. The 4 failures are the known Firefox launch failures: mobile-layout x2, vue.spec, and
  install-app-firefox. Log: `SHARED/feat-306-review-e2e.log`.
- `pnpm --filter frontend test:e2e:csp` (own DB `itvibe_template_306a`): enforce
  7/7, report-only 7/7. Log: `SHARED/feat-306-review-csp.log`.
- `pnpm format:check` after the final commit: clean.
- Not run locally: `test:visual` (the review fixes change no visuals), `make test-pg` and
  `make test-redis` (no backend change; CI `test-pg` and `test-redis` cover them).

## Manual verification (golden path)

Covered by e2e on the mock project:

- On the sign-in page, a pressed button keeps its size under reduced motion and squeezes
  without it.
- The dashboard security card: one status while loading, which stays mounted with no text
  afterwards.
- The admin MFA reset notice appears in its region.
- Support chat: the history loads, and a message is sent and answered.
- Back and Forward restore the scroll position (page-scroll.spec).

## Second review (`ui-polish/306-review2`)

A second review of PR #965 reproduced three issues. Each one got a failing test first.

1. **P1: the support chat locks up after a reconnect.** A message sent while the history
   loads waited for that read. A reconnect started a second read. The second read waited for
   the message, and the message waited for the second read, so it never reached the
   WebSocket. Fix in `stores/support.ts`: each local message is `queued`, `sending` or
   `unconfirmed`. A history read waits only for `sending` messages. `handOver(id)` waits for
   the read in flight, then marks the message `sending` in the same turn. A read never waits
   for a `queued` message, so the two can no longer wait on each other. `useSupportChat`
   calls `handOver` before `callWs`. A dropped connection no longer clears `isSending` while
   a send is still undecided; that send clears it when it ends.
   Test: SupportView.spec, "a reconnect while a message waits for the history read: both go
   on".
2. **P1: an unconfirmed message disappears.** A send that got no answer used to stop being
   tracked as local. A history read that came before the server stored it then dropped the
   message. Now "the send ended" and "delivery confirmed" are separate states. An
   `unconfirmed` message stays in the conversation, dimmed, with "Delivery not confirmed",
   "Send again" (the same request with the same `clientMessageId`) and "Discard". It stays
   until a history read returns its `clientMessageId` or the user discards it.
   The history API now returns `clientMessageId` on user messages that were sent with one:
   shared `SupportChatHistoryItemSchema` has `'clientMessageId?'` and `support-service.ts`
   maps it. The docs rule "do not compare texts" is kept. The old hard-coded English error
   is replaced by the per-message status, with locale strings in en, uk and pl. A refused
   resend keeps the message `unconfirmed` and shows the error.
   Tests: SupportView.spec (4 tests), support.spec (4 tests on the store contract),
   support-service.spec, support-history-http.pg.test.
3. **P2: Back loses the loaded notifications.** If 20 new notifications arrived while one
   from page 2 was open, the first page read again shared nothing with the list. `mergeHead`
   then replaced the whole list. Fix in `stores/notifications.ts`: `closeGap` reads the
   pages after the new first page until one reaches the kept list (its oldest id is at or
   below the list's newest id), there are no more, or `NOTIFICATIONS_GAP_PAGES` (5) were
   read. Past that cap the list is replaced. `mergeHead` now joins on that range rule
   instead of a shared id. "Unread only" and an account change still replace the list.
   A dropped read (newer list, other account, mark-read) stops the gap reads.
   Tests: notifications.spec (gap closed; cap reached means replace), mock e2e
   page-scroll.spec "Back below the first page after a full page of new ones". This e2e
   failed with the cap set to 0: notification-61 was missing.

4. **Follow-up (asked by the coordinator): an accepted message.** The server answers `ok`
   and inserts the message in the background, so a read in that window could drop it.
   `settleMessage` now marks the message `accepted`. It is not dimmed and has no retry, and
   it stays until a history read returns its `clientMessageId`. Two existing SupportView
   tests served the stored copy without `clientMessageId`, which the real server now sends;
   they now use `storedLastSent(id)`. Tests (failing first): SupportView.spec "an accepted
   message not stored yet", plus support.spec "keeps an accepted message until the history
   has it". Docs: "Client on refusal" in both locales.

### Files (second review)

- frontend: `src/stores/support.ts`, `src/composables/useSupportChat.ts`,
  `src/views/SupportView.vue`, `src/locales/{en,uk,pl}.ts`, `src/stores/notifications.ts`.
- tests: `src/views/__tests__/SupportView.spec.ts`, `src/stores/__tests__/support.spec.ts`,
  `src/stores/__tests__/notifications.spec.ts`, `e2e/mock/page-scroll.spec.ts`.
- shared: `src/responses/support-controller.ts`.
- backend: `src/app/services/support/support-service.ts` (+ `.spec.ts`),
  `support-history-http.pg.test.ts`.
- docs: `documentation/backend/ai.md`, `documentation/en/backend/ai.md` ("Chat history",
  "Client on refusal").

### Evidence (second review)

- `make check`: exit 0. Log: `SHARED/feat-306-review2-check.log`.
    - frontend: 127 files / 1785 tests. backend: 273 / 3991. landing: 6 / 103.
      api-playground: 11 / 115. shared: 162.
    - Lint: 0 errors, 3 warnings, all pre-existing.
    - Cold start /login: max 131.8 KB (uk) against a 141.1 KB budget. The new uk strings
      added 0.2 KB.
- PG suite, scoped to the support history HTTP test and the support repository:
  `PG_TEST_URL=… REDIS_TEST_URL=… vitest --config vitest.pg.config.ts`. 3 files, 39 passed,
  0 skipped.
- `pnpm docs:build && pnpm docs:verify`: all checks passed. Log:
  `SHARED/feat-306-review2-docs.log`.
- `pnpm --filter frontend test:e2e` (full, under the lock): 265 passed, 4 failed. The 4 are
  the known Firefox launch failures: mobile-layout x2, vue.spec, install-app-firefox. Log:
  `SHARED/feat-306-review2-e2e.log`.
- `pnpm --filter frontend test:e2e:csp` (own DB `itvibe_template_306a`): enforce 7/7,
  report-only 7/7. Log: `SHARED/feat-306-review2-csp.log`.
- After item 4:
    - `make check`: exit 0. frontend 127 / 1787, backend 273 / 3991, landing 103,
      api-playground 115, shared 162. Lint: 3 pre-existing warnings. Cold start: 131.8 KB.
      Log: `SHARED/feat-306-review2-check2.log`.
    - docs build and verify: passed. Log: `SHARED/feat-306-review2-docs2.log`.
    - mock e2e for support, page-scroll and notifications (under the lock): 28 passed. Log:
      `SHARED/feat-306-review2-e2e2.log`.
- `pnpm format:check` after the final commit: clean.
