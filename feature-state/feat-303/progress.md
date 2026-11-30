# feat-303 — Dashboard: the security card (Р13)

Branch `ui-polish/feat-303`, based on `origin/feat/ui-polish` (77067267).

## Current state

Done. The dashboard has a "Security" card: the number of active sessions, whether the
authenticator app is on and how many passkeys there are, each part with a skeleton, an error
with a retry and (for the factors) an empty state. Rows link to `/account#sessions` and
`/account#security`. No backend changes.

## What was done

- `components/dashboard/DashboardSecurityCard.vue` (new): two independent requests of the
  existing API on mount — `accountApi.listSessions()` (`GET /account/sessions`, first page:
  `current` + `others`; a `nextCursor` shows the count as `N+`) and `mfaApi.status()`
  (`GET /account/mfa`, which carries `totp.enabled` and the passkey count, so the passkey list
  endpoint is not needed). Each part: skeleton in a `role="status"` `aria-busy` region with a
  `.visually-hidden` loading text; error (`role="alert"`, a non-success answer or a thrown
  request) with a "Retry" `UiButton`; data rows as links (`UiBadge` success "On" / neutral
  "Off" / "None"). No second factor at all → `UiEmptyState` (h3) "No second factor yet" with a
  link to `/account#security`. A failure stays in its part; the rest of the card and the page
  render. The card does not listen to or open the WebSocket.
- `views/DashboardView.vue`: the card after the Account card, `v-if` not in a recovery session
  (`userStore.recovery`); the guard already sends such a session to `/account`.
- `__tests__/navigation-whitelist.spec.ts`: `components/dashboard/DashboardSecurityCard.vue`
  whitelisted deliberately (the card opens the sessions and sign-in security sections).
- Locales en/uk/pl: `dashboard.security.*`.
- Docs (both locales): getting-started expected result lists the Security card;
  frontend/index lists the card among the links to `/account`.
- `e2e-visual/visual.spec.ts`: the dashboard screen answers the two requests (`setup`).

## Files touched

- `packages/frontend/src/components/dashboard/DashboardSecurityCard.vue`,
  `__tests__/DashboardSecurityCard.spec.ts`
- `packages/frontend/src/views/DashboardView.vue`, `views/__tests__/DashboardView.spec.ts`
- `packages/frontend/src/__tests__/navigation-whitelist.spec.ts`
- `packages/frontend/src/locales/{en,uk,pl}.ts`
- `packages/frontend/e2e/mock/dashboard.spec.ts`, `e2e-visual/visual.spec.ts`
- `documentation/{,en/}guide/getting-started.md`, `documentation/{,en/}frontend/index.md`

## Evidence of Completion

- `./init.sh` baseline: started before the first edit; it ran concurrently with the work and its
  only failure was `locales.spec.ts` "uk/pl is translated" on an intermediate `atLeast: '{count}+'`
  key of this ticket (removed). Base 77067267 was green on the feat-300 merge.
- Unit (TDD): `DashboardSecurityCard.spec.ts` 9 tests (skeleton busy regions, session count and
  `N+`, factors and links, "None", empty state, sessions error + retry, MFA error + retry, thrown
  request); `DashboardView.spec.ts` +1 (card present, absent in a recovery session);
  `navigation-whitelist.spec.ts` green with the new entry.
- `make check`: exit 0 — frontend 117 files / 1567 tests, backend 273 / 3990, landing 103,
  api-playground 115, shared 30; `/login` cold start max 130.9 KB (uk, 133 991 B) of 141.1 KB.
- Narrow e2e `e2e/mock/dashboard.spec.ts`: 13 passed (2 new: "shows the sessions and the
  factors; the sessions row opens /account#sessions" — skeleton, counts, click → `/account#sessions`
  with `#sessions` in the viewport; "a failed request stays in the card, and a retry reads it
  again" — 500 on sessions, page and empty state still there, Retry → count).
- Full `pnpm --filter frontend test:e2e`: 235 passed, 4 failed — the 4 known Firefox launch
  failures (`vue.spec`, `mobile-layout` ×2, `install-app-firefox`), environment only.
- `pnpm docs:build && pnpm docs:verify`: all checks passed.
- `test:visual` before (src at 77067267 + the new dashboard request mocks) / after: 32/36
  identical; 4 differ as intended — `dashboard` × light/dark × desktop/phone (the new card).
  PNGs not committed.
- Manual golden path (visual screenshots): desktop 3-column grid shows Account, Security
  (Active sessions 2, Authenticator app "On" badge, Passkeys 1, chevrons), Notifications; phone
  one column with the card between Account and Notifications, dark mode readable.

## Notes for Next Session

Nothing left.
