# feat-301 — admin, service and legal pages (spec stories 62–63)

Branch `ui-polish/feat-301`, based on `origin/feat/ui-polish` (77067267), merged with
`origin/feat/ui-polish` at 74e3e319 (feat-303).

## Current state

Done. Admin tables share one density, keep the column headers on screen while the rows scroll,
and show roles and statuses as `UiBadge`; every admin page has `UiPageHeader`. Legal and service
pages read as one centred column of at most 720px under `UiPageHeader`, with 16px text and a
1.7 line height. Р1 holds: `/admin` keeps `meta.ownScroll`; the reading pages use
`min-height: 100%`, and `/terms` at 1280×800 still does not scroll.

## What was done

- New primitive `UiReadingPage` (`<main>`, 45rem column, `UiPageHeader` from `title` /
  `subtitle`, reading typography for the default slot, slot `actions`), unit test, README row.
- Legal pages (`/terms`, `/privacy-policy`, `/cookies`, `/ai-policy`, `/about`) and 404 on
  `UiReadingPage`; `class="static-view"` kept on the legal pages (page-scroll.spec).
- Service pages (`/verify-email`, `/reset-password`, `/oauth/link/confirm`) on `UiReadingPage`
  instead of the centred gradient cards; forms on `UiField` + `UiInput`, buttons `UiButton`.
  Ids and classes used by tests are kept (`#reset-password`, `#reset-password-confirm`,
  `.reset-password-primary`, `#verify-email-password`).
- `assets/admin.css`: `.admin-page` (fills `.admin-content`, now a flex column), `.table-wrap`
  (a card that scrolls the rows, so `thead th` sticks), `.admin-table` (one density for all
  tables), row/cell helpers. The per-view copies of the table styles are gone.
- Users, User Online, History Online, Knowledge Base, Audit log: `UiPageHeader` (KB heading
  h2 → h1, its actions as `UiButton sm`), `admin-table`, badges: roles (`ROLE_TONES` in
  `role-options.ts`), First/Last, Active/Indexed/Screenshot, KB init state, app type;
  load-more and row actions as `UiButton`.
- Below 768px the admin sidebar is a horizontal strip of tabs above the page (before, it took
  220px of a 390px screen and squeezed the page).
- Tests: `e2e/mock/admin-tables.spec.ts`, `e2e/mock/reading-pages.spec.ts`; `test:visual` gets
  `terms` and `verify-email` screens, admin users with 4 users and the audit log with an event.

## Files touched

- `packages/frontend/src/components/ui/UiReadingPage.vue`, `README.md`,
  `__tests__/UiReadingPage.spec.ts`
- `packages/frontend/src/views/{TermsAndConditions,PrivacyPolicy,CookiesPolicy,AiPolicy,
ManifestoSocial,NotFoundView,VerifyEmailView,ResetPasswordView,OAuthLinkConfirmView}.vue`
- `packages/frontend/src/views/admin/{AdminLayout,AdminUsersView,AdminUserOnlineView,
AdminHistoryOnlineView,AdminKnowledgeBaseView,AdminAuditLogView}.vue`, `role-options.ts`
- `packages/frontend/src/assets/admin.css`
- `packages/frontend/e2e/mock/admin-tables.spec.ts`, `reading-pages.spec.ts`,
  `e2e-visual/visual.spec.ts`

## Evidence of Completion

- `./init.sh` baseline: green up to lint, where it failed only on my new (then untyped) spec;
  `make check` rerun on the base + specs: exit 0.
- Red first: the new specs failed 13/14 on the base (column width, sticky header, badges,
  density, page headers).
- `make check` after merging `origin/feat/ui-polish` (74e3e319): exit 0 — frontend 1569 tests,
  backend 3990, landing 103, api-playground 115; `/login` cold start 130.9 KB (uk) of
  141.1 KB.
- Narrow e2e: `reading-pages`, `not-found`, `oauth-link`, `page-scroll`, `unauthorized`,
  `sentry-off` 35 passed; `admin-*`, `page-scroll`, `dashboard`, `app-header` 79 passed.
- Full `pnpm --filter frontend test:e2e` (after the merge): 249 passed, 4 failed — the known
  Firefox launch failures (`vue.spec`, `mobile-layout` ×2, `install-app-firefox`),
  environment only.
- `test:visual` before (base 77067267 + the new screens and data) / after: 28/44 identical;
  16 differ as intended — `admin-users`, `admin-audit`, `terms`, `verify-email` × light/dark ×
  desktop/phone. PNGs not committed.
- Manual golden path (from the visual screenshots): `/admin/users` shows the page header, the
  filter card and the table card with role badges; on a phone the admin tabs sit above the
  page. `/terms` and `/verify-email` show the header, the 720px column and the action button.

## Notes for Next Session

None; ticket complete. Not changed: the admin filter bars (`AdminFilterBar`,
`AuditLogFilters`) and the users role `<select>` stay native (restyled only); `UiSelect` would
change the order of `v-model` and `@change` that the list reload depends on.
