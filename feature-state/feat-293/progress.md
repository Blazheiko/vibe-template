# feat-293 — Прокрутка сторінок і кнопки авторизації

Plan: `docs/plan/ui-polish-plan.md`, `### feat-293`, decision Р1. Branch `ui-polish/feat-293`.

## Done

1. `.app-main` (App.vue) wraps `<router-view>` and scrolls; the header sits above it.
   `meta.scrollable` removed, `meta.ownScroll` on `/support` and `/admin`. Heights:
   `SupportView` `100%`, `.admin-shell` `flex: 1; min-height: 0`, static pages and Login
   `min-height: 100%`.
2. `/notifications` without `.notifications-scroll`. The store merges a first page read again
   over a loaded list (new on top, known updated, tail and cursor kept); the filter switch and
   reset still replace. Store tests added.
3. `utils/main-scroll.ts`: `.app-main` position per history entry, restored on Back/Forward with
   a bounded wait for async pages; a new page starts at the top or at its fragment.
   `scroll-margin-top: 16px` for anchors inside `.app-main`.
4. `auth-forms.css`: 10px between adjacent `.auth-button` (not in the choice grid); outlined
   secondary (`--accent-color` border, `--accent-hover` text, transparent); the two hard-coded
   rgba values use `--accent-medium` / `--accent-light`.
5. Docs: `documentation/{,en/}frontend/index.md` name `ownScroll` instead of `scrollable`.

## Deviation

- Back/Forward is detected through `history.listen` + `afterEach`/`nextTick`, not the router's
  `scrollBehavior`: it is deprecated in the installed vue-router (`@typescript-eslint/no-deprecated`
  fails lint) and it scrolls the window, not `.app-main`.
- "Waiting for the page": polling until the saved position fits (≤3 s) instead of an explicit
  `ready` signal from the page; the plan allows either.

## Files

- `packages/frontend/src/App.vue`, `src/env.d.ts`, `src/router/index.ts`,
  `src/utils/main-scroll.ts` (+ `__tests__/main-scroll.spec.ts`)
- `src/stores/notifications.ts` (+ `__tests__/notifications.spec.ts`)
- `src/views/{NotificationsView,SupportView,Login,AiPolicy,CookiesPolicy,ManifestoSocial,
  PrivacyPolicy,TermsAndConditions,VerifyEmailView,ResetPasswordView,OAuthLinkConfirmView}.vue`,
  `src/views/admin/AdminLayout.vue`
- `src/assets/auth-forms.css`
- `e2e/mock/page-scroll.spec.ts` (new), `e2e/mock/notifications.spec.ts`,
  `e2e/mock/forgot-password.spec.ts`
- `documentation/frontend/index.md`, `documentation/en/frontend/index.md`

## Evidence of Completion

- `make check`: green (frontend 97 files / 1152 tests, backend 273 / 3989, landing 6 / 103).
  One earlier run hit a load flake in backend `upload-limits.transport.spec.ts`; it passes alone
  (7/7) and in the rerun of `make check`.
- `check-cold-start`: `/login` max 138.8 KB (uk), budget 141.1 KB. Before (plan baseline):
  141 564 B ≈ 138.2 KB.
- `pnpm docs:build && pnpm docs:verify`: `verify-dist: all checks passed`.
- `playwright --project=mock page-scroll notifications support forgot-password`: 44 passed.
- `pnpm --filter frontend test:e2e` (full, CI=1, under the lock): 176 passed, 4 failed. All 4
  are Firefox projects (`mobile-layout` ×2, `vue.spec`, `mock/install-app-firefox`) failing at
  `browserType.launch: Failed to launch the browser process` ("Could not find profile folder"),
  i.e. the local Firefox install after the reboot, not this change. Chromium, WebKit,
  Mobile Safari and all other mock specs pass, including the same `mobile-layout` specs.
- `test:visual`: not run.

## Manual golden path

Covered by the e2e mock checks at 1280×800 and 375×667 with font 16 and 20: `/account` scrolls to
the last section with the header at `top = 0`; `/account#sessions` lands below the header;
`/support` input in the window, only the chat scrolls; `/notifications` scrolls in `.app-main`,
"Show more" keeps the position, Back restores it (±10px) with the second page kept and a new
notification on top; `/terms` does not scroll; `/` and `/login` buttons reachable at 20px.
