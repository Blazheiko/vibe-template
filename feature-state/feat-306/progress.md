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
