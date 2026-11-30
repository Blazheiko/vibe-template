# feat-296 — /dashboard v1, the target after sign-in, the menu

Branch `ui-polish/feat-296`, based on `origin/feat/ui-polish` (`0249a5bd`), merged with the tip
that brought feat-297 (`9918ed56`). Plan: `docs/plan/ui-polish-plan.md`, section `### feat-296`,
decisions Р5, Р6, Р13; spec sections "Навігація" and "Dashboard".

## State

Done. All six tasks of the plan.

## What was done

1. **Route and page.** `/dashboard` (`Dashboard`, `requiresAuth`, lazy) with
   `views/DashboardView.vue`: the greeting with the avatar (initial without a picture) and the
   name; cards Account, Notifications (unread count from the notifications store) and Support;
   the admin card (only for a staff role, links from `adminPagesFor(role)`); the reminder to
   confirm an unverified email. No requests of its own. Grid: 1 column, 2 from 768px, 3 from
   1280px. Spacing and type on the feat-297 scale.
2. **Primitives** `UiPageHeader` (title `h1`, subtitle, slots `leading`, `actions`) and `UiCard`
   (icon, title, aside, body, footer; `interactive` with a stretched `.ui-card__link`), listed in
   `components/ui/README.md`. `UiIcon` gained `layout-grid`, `user`, `shield`, `mail`,
   `chevron-right`.
3. **One sign-in target rule** in `utils/navigation-target.ts`: `SIGNED_IN_HOME = '/dashboard'`,
   `resolveSignedInTarget({ redirectQuery, storedOAuthTarget, recovery, kind })` (the Р13
   matrix), used by `useCompleteSignIn` (form), `App.vue` `initializeApp` (start, OAuth return,
   recovery), `OAuthLinkConfirmView` (link confirmation; its button now says "Continue");
   `adminRedirect` sends a role without admin pages to `SIGNED_IN_HOME`; the admin exit, the logo
   and Back's fallback already used the constant. `Login.vue` no longer pushes `UserAccount` on
   `?oauth=success`: when the app has the user already (its start is navigating) it does nothing,
   otherwise it clears the query and emits `init_app`. One navigation, checked in e2e.
4. **Recovery guard**: `recoveryGuardTarget` in the router's `beforeEach` sends a recovery session
   from any `requiresAuth` route except `/account` to `/account`; App.vue's start redirect stays.
5. **Menu**: "Dashboard" first in Navigation (`UiIcon`, `aria-current="page"` on `/dashboard`),
   only outside a recovery session (`headerModel` output `dashboardItem` → `MenuButton` prop
   `dashboard`); the duplicate "Account" item and the `menu.account` key removed. `headerModel`
   input `dashboard` hides Back on `/dashboard`. Labels: en Dashboard, uk Огляд, pl Przegląd.
6. **Docs** (both locales): `frontend/index.md` (views, Back fallback, sign-in rule, guard,
   whitelist, admin redirect), `backend/oauth.md` (where a sign-in ends), `guide/getting-started.md`
   (the dashboard after sign-in, a new screenshot `public/screenshots/dashboard.jpg`, the removed
   "Connected" status no longer promised).

Whitelist: `src/__tests__/navigation-whitelist.spec.ts` lists the files allowed to name
`UserAccount` or a `'/account…'` literal (comments stripped) and fails on a stale entry too.

## Files touched

`packages/frontend/`: `src/App.vue` (script only), `src/router/index.ts`,
`src/utils/{navigation-target,header-model}.ts`, `src/composables/useCompleteSignIn.ts`,
`src/views/{DashboardView,Login,OAuthLinkConfirmView}.vue`, `src/views/admin/admin-pages.ts`,
`src/components/{AppHeader,MenuButton}.vue`, `src/components/ui/{UiPageHeader,UiCard,UiIcon}.vue`,
`src/components/ui/README.md`, `src/locales/{en,uk,pl}.ts`; tests
`src/__tests__/navigation-whitelist.spec.ts`, `src/views/__tests__/DashboardView.spec.ts`,
`src/utils/__tests__/{navigation-target,header-model}.spec.ts`,
`src/components/__tests__/{AppHeader,MenuButton,AuthModals}.spec.ts`,
`src/composables/__tests__/{auth-composables,useAccessSync}.spec.ts`,
`src/views/__tests__/OAuthLinkConfirmView.spec.ts`, `src/views/admin/__tests__/admin-pages.spec.ts`,
`e2e/mock/{dashboard (new),app-header,oauth-link,login,register,mfa,admin-roles,passkeys}.spec.ts`,
`e2e-live/{support.ts,sign-in-redirect,mfa,passkeys,mfa-continuation,roles,staff-passkey-mode,reauth-step-up}.spec.ts`,
`e2e-visual/visual.spec.ts`. `documentation/{,en/}{frontend/index,backend/oauth,guide/getting-started}.md`,
`documentation/public/screenshots/dashboard.jpg`.

## Evidence of Completion

- `./init.sh` baseline on `0249a5bd`: green (exit 0).
- `make check` after the merge with `9918ed56`: green. Frontend 111 files / 1527 tests, backend
  273 / 3990, shared 162, landing 103, api-playground 115, documentation 26; 0 failed, 0 skipped.
- **Cold start** (`check-cold-start`, `/login`, uk): 133 422 B = 130.3 KB of the 141.1 KB budget
  (129.2 KB on the base per feat-297; `navigation-target.ts` joins the entry through the router).
- `pnpm --filter frontend test:e2e` (full, under the lock, after the merge): 228 passed, 4 failed
  — the four Firefox projects that cannot launch in this sandbox (`mobile-layout` ×2, `vue.spec`,
  `install-app-firefox`), environment only.
- e2e mock narrow (before the merge): `dashboard.spec.ts` 11 passed (form sign-in → dashboard →
  account → Back; safe/unsafe `?redirect=`; `/account` from outside → Back replaces to
  `/dashboard`; a valid session on `/login`; `?oauth=success` with a kept target: exactly one
  navigation to `/support`, without one: one navigation to `/dashboard`; cards, unread count,
  admin card, email reminder; menu item, `aria-current`, closing; logo from `/support` and the
  admin area; recovery session on `/dashboard` → `/account`, no menu item) and the touched specs
  (`app-header`, `oauth-link`, `login`, `register`, `mfa`, `admin-roles`, `passkeys`,
  `page-scroll`, `notifications`, `header-keyboard`): 121 passed after the fix of the two
  navigation-count tests.
- **e2e-live** (`pnpm --filter frontend test:e2e:live`, under the lock, PG + Redis local):
  live 45 passed, live-passkey 3 passed, live-prefix 3 passed. A first run failed 9 admin specs
  because the shared `vibe_e2e_live` database was stale: its seeded admin had no TOTP factor (the
  seed adds one only when it creates the admin), so the admin area answered 403. The three e2e
  databases were dropped and the suites recreated them; all green.
- `pnpm docs:build && pnpm docs:verify`: passed.
- `test:visual` before (base src) / after: 32 baselines; after, 24 equal and 8 differ —
  `dashboard` (new page; the base showed 404) and `menu` (Dashboard item, no duplicate Account)
  in light/dark × desktop/phone. Nothing else changed. PNGs not committed.

### Manual golden path

Mock app at 1280×800 (`documentation/public/screenshots/dashboard.jpg`) and the visual
screenshots at 390px: the greeting, three cards in a row on desktop, one column on a phone, the
email reminder above, the admin card for an admin, the menu with Dashboard first.

## Notes for Next Session

- feat-303 adds the security card into `.dashboard__grid` of `DashboardView.vue`.
- A new link to the account page has to be justified in the whitelist test.
