# feat-298 — `/account`

Branch `ui-polish/feat-298`, based on `origin/feat/ui-polish` (`59aad8ad`: feat-293…297, 302,
304, 305). Plan: `docs/plan/ui-polish-plan.md`, section `### feat-298`, decision Р9; spec
"Преміальний вигляд", stories 56–59.

## State

Done. All four tasks of the plan.

## What was done

1. **Layout (stories 56–57).** The page is a profile head, then the sections. From 1024px a
   sticky section navigation (`<nav aria-label="Account sections">`, anchors to every section)
   sits next to the sections, and each section is two columns: title and description on the
   left, the controls in a `UiCard` on the right. Below 1024px one column and no navigation.
   The frame is `components/account/AccountSection.vue`; the order and anchors are
   `components/account/account-sections.ts` (`profile`, `password`, `security`, `sessions`,
   `sign-in-methods`, `contacts`, `appearance`, `push`, `notifications`). A navigation link
   pushes `{ hash }` through the router, so `main-scroll`/`scrollToHash` (feat-293) scroll
   `.app-main`; the current link gets `aria-current="location"`. `#sessions` and
   `?section=security` work as before.
2. **Primitives.** `UiInput`, `UiSelect` (shared look in `ui/ui-control.css`: neutral
   `--surface-0`, accent focus — story 58), `UiBadge` (tones neutral/accent/success/warning/
   danger; text `--text-primary`, the tone a tinted background and a dot). `UiIcon`
   `chevron-down`. All account text fields and selects use them; password and contact fields
   got visible labels (`UiField`) instead of placeholders. Session badges are `UiBadge`, the
   session buttons `UiButton`. API in `components/ui/README.md`.
3. **Profile head (story 59).** `UiPageHeader` with a 72px avatar, the name as the page's `h1`,
   the email, and the email state as a `UiBadge` (warning "Email not verified" with a ghost
   "Resend verification email" action, or success "Verified"). The OAuth "awaits confirmation"
   line uses the same badge with its own action.
4. **Tests.** Unit: `UiInput.spec.ts`, `UiSelect.spec.ts`, `UiBadge.spec.ts` (new),
   `UserAccount.spec.ts` (+5: profile head, the navigation links every section, a link pushes
   the hash, badge with/without the action). e2e: `e2e/mock/account-layout.spec.ts` (new: two
   columns + navigation at 1024 and 1280, one column on a 375 phone, no horizontal overflow, a
   navigation link scrolls and marks itself). `page-scroll.spec.ts` unchanged and green.
   Selector `.profile-copy h1` → `[data-testid="account-profile"] h1` in mock
   `account-profile`, `default-palette` and e2e-live `account-profile`.

Locales (en/uk/pl): `account.nav.label`, `account.sections.*`,
`account.emailVerification.verified`, `account.contactMethods.country`.

No public documentation describes the account page's markup or the UI primitives, so
`documentation/` is unchanged.

## Files touched

`packages/frontend/`: `src/views/UserAccount.vue`; `src/components/account/`
`AccountSection.vue` (new), `account-sections.ts` (new), `account-sections.css`,
`AccountAvatarSection.vue`, `AccountProfileForm.vue`, `AccountPasswordSection.vue`,
`SignInSecurity.vue`, `ActiveSessions.vue`, `AccountSignInMethods.vue`,
`AccountContactLinking.vue`, `AccountAppearanceSettings.vue`, `AccountPushSettings.vue`,
`NotificationPreferences.vue`; `src/components/ui/` `UiInput.vue`, `UiSelect.vue`,
`UiBadge.vue`, `ui-control.css` (new), `UiIcon.vue`, `README.md`; `src/locales/{en,uk,pl}.ts`;
tests listed above.

## Evidence of Completion

- `./init.sh` before the change: green (`/login` cold start 129.9 KB uk).
- `make check`: format, typecheck, lint, bundle graph, cold start, tests green; frontend
  114 files / 1545 tests passed, landing 103, api-playground 115, backend 3989 of 3990 — the
  known flake `upload-limits.transport.spec.ts` ("20 parallel 50 MiB uploads") failed under
  the parallel load and passed on its own rerun (7/7).
- Cold start `/login` (uk, gzip): 133 041 B before → 133 606 B after (+565 B: the new locale
  strings), budget 141.1 KB.
- e2e narrow (`--project=mock`): account-layout, page-scroll, account-profile,
  default-palette, font-scale, app-header, dashboard — 66 passed; earlier run with mfa,
  passkeys, admin-staff-mfa, notifications — all of those passed.
- e2e full (`pnpm --filter frontend test:e2e`, under the lock): 232 passed, 4 failed — the
  4 Firefox specs (`mobile-layout` ×2, `vue.spec`, `install-app-firefox`) that cannot launch
  Firefox in this sandbox
  (`sandbox_extension_issue_file_to_process … Operation not permitted`); known environment
  noise, unrelated to the change.
- `origin/feat/ui-polish` had no new commits since `59aad8ad` at the end, so the merge was a
  no-op; `make check` and the e2e above ran on the final tree.
- `test:visual`: baselines on `59aad8ad`, then after the change: 28 passed, 4 differ — only
  `account` (light/dark × desktop/phone), as intended. PNGs not committed.
- Golden path checked by full-page screenshots (light/dark, 1280 and 390) with MFA, sessions,
  sign-in methods and notification preferences answered.

## Notes for Next Session

Nothing open. feat-299 (auth modals) and feat-301 (admin) reuse `UiInput`/`UiSelect`/
`UiBadge`; see `components/ui/README.md`.
