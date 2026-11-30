# feat-295 — One app header, minimal tokens and the Back button

Branch `ui-polish/feat-295`, based on `origin/feat/ui-polish` (`3f41a06c`, then merged with the
tip that brought feat-304). Plan: `docs/plan/ui-polish-plan.md`, section `### feat-295`,
decisions Р4, Р6, Р7, Р8, Р9 (minimal set), Р10; Р8 and Р10 approved by the owner.

## State

Done. All six tasks of the plan.

## What was done

1. **Tokens (Р9, minimal set)** in `packages/frontend/src/styles.css`:
    - `--surface-0` (the page; per palette in `[data-theme]`, `#141820` dark), `--surface-1`
      (`#ffffff` / `#1c2130`), `--surface-2` (neutral hover fill, `#eceff4` / `#242b39`),
      `--border-subtle` (`#e2e6ec` / `#272e3c`), `--focus-ring` (`var(--accent-text)`),
      `--header-height` (56px; 52px up to 768px). `App.vue` no longer defines the height
      (it was 48px on phones) nor `--app-header-bg`.
    - Aliases: `--bg-primary` → `--surface-0`, `--bg-secondary` and `--surface-color` →
      `--surface-1`.
    - `vite.palette.ts` `readPalettes` resolves `var()` aliases, so `vite.product.ts`,
      palette-consistency and theme-boot still read hex values for `--bg-primary`.
2. **`AppHeader`** (`src/components/AppHeader.vue`):
    - loaded with `defineAsyncComponent` from `App.vue`, not rendered on `/`, `/login`,
      `/register` (the only routes with `meta.hideHeader`; `meta.showBack` is gone);
    - the variant rule is `src/utils/header-model.ts` (`headerModel`): `admin` on `/admin/*`,
      `app` for a signed-in user anywhere else, `public` for an anonymous visitor; a recovery
      session is `app` without the Support link, the bell and the connection status;
    - neutral look (Р8): `--surface-1` at 88 % with `backdrop-filter: blur(12px)`, a
      `--border-subtle` bottom line; accent only on the active Support link and the focus ring.
      `MenuButton` and `NotificationBell` restyled to match (36px, `--surface-2` hover,
      `--focus-ring`, 44px menu target on phones).
3. **`AdminLayout`**: `.admin-header` and `goBack` removed; the `admin` header variant has the
   title and the "Back to app" exit (`router.push(SIGNED_IN_HOME)`). The sidebar hover pair
   (`--accent-light` / `--accent-text`) was already done by feat-305; the active item now takes
   `--on-accent` instead of `#fff`.
4. **`UiIcon`** (`src/components/ui/UiIcon.vue`, Р7): `chevron-left`, `menu`, `bell`,
   `help-circle`, `home`, `log-out`; 24×24 stroke 1.75 `currentColor`, `aria-hidden` unless a
   `label` is given. Used by the header, the menu button and the bell.
5. **Back (Р6)**: `src/utils/navigation-target.ts` with `SIGNED_IN_HOME = '/account'` and
   `resolveBackTarget({ back, signedIn })`: `router.back()` when `history.state.back` is a safe
   in-app path (and, for a signed-in user, not `/`, `/login`, `/register`); otherwise
   `router.replace(SIGNED_IN_HOME | '/')`. 36px button, chevron moves 2px on hover/focus, text
   from 768px, 44px target below. An anonymous visitor with nothing to go back to sees "Home".
6. **Connection status (Р10)**: `connectionIndicator(status, everOpened)`: nothing before the
   first open (`socketGeneration > 0`) or while open; then "Reconnecting…" / "Offline". Not in
   `public` or recovery. The header carries `data-socket` (`open`/`connecting`/`closed`) for
   tests that wait for the socket (e2e-live `account-profile.spec.ts` switched to it).
7. Locales (en/uk/pl): `header.home`, `header.adminTitle`, `header.exitAdmin`,
   `header.connection.{status,reconnecting,offline}`; the old `header.websocket*` keys removed.
8. Docs: `documentation/{,en/}frontend/index.md` describe the variants and Back.

## Files touched

`packages/frontend/`: `src/styles.css`, `src/App.vue`, `src/env.d.ts`, `src/router/index.ts`,
`src/components/AppHeader.vue`, `src/components/MenuButton.vue`,
`src/components/notifications/NotificationBell.vue`, `src/components/ui/UiIcon.vue`,
`src/views/admin/AdminLayout.vue`, `src/utils/header-model.ts`,
`src/utils/navigation-target.ts`, `src/locales/{en,uk,pl}.ts`, `vite.palette.ts`; tests
`src/__tests__/contrast.spec.ts`, `src/components/__tests__/AppHeader.spec.ts`,
`src/components/ui/__tests__/UiIcon.spec.ts`, `src/utils/__tests__/{header-model,navigation-target}.spec.ts`,
`e2e/mock/app-header.spec.ts`, `e2e/mock/header-keyboard.spec.ts`,
`e2e-live/account-profile.spec.ts`; `documentation/frontend/index.md`,
`documentation/en/frontend/index.md`.

## Evidence of Completion

- `./init.sh` baseline on `3f41a06c`: green.
- **Cold start** (`check-cold-start`, `/login`, uk, gzip JS+CSS), budget 144 500 B:
    - before (base `3f41a06c`): 142 647 B;
    - after, on the same base: 131 594 B (−11 053 B);
    - after merging the tip with feat-304 (`theme-boot.js` counted; 143 586 B before this
      ticket per feat-304 notes): **132 174 B**.
- `make check` after the merge: green. Unit tests: frontend 108 files / 1458 tests, backend
  273 / 3990, shared 162, landing 103, api-playground 115, documentation 26, scripts 30; all
  passed, 0 skipped.
- `contrast.spec.ts`: `--focus-ring` ≥ 3:1 on `--surface-0/1/2`, `--text-primary` and
  `--text-secondary` ≥ 4.5:1 on `--surface-2`, aliases resolve to the surfaces; 6 palettes ×
  2 modes, all green.
- `pnpm docs:build && pnpm docs:verify`: passed.
- `pnpm --filter frontend test:e2e` (full, after the merge, under the lock): 213 passed,
  4 failed — the four Firefox specs that cannot launch in this macOS sandbox
  (`mobile-layout` ×2, `vue.spec`, `install-app-firefox`), known environment issue. The new
  `e2e/mock/app-header.spec.ts` (header height = token on `/account`, `/support`,
  `/notifications`, `/admin/users`, `/terms` anonymous and signed in, `/verify-email`, 404, at
  1280px (56) and 375px (52); no header on `/`, `/login`; variants; Back scenarios) is green.
- `test:visual`: baselines taken on `dfe61fe8` (base with feat-304), then compared: 8 same,
  20 differ — every screen with the header (account, support, admin-users, admin-audit, menu ×
  light/dark × desktop/phone), as intended (neutral header, admin header gone). Login/register
  screens unchanged. PNGs not committed.

## Manual verification (golden path)

Covered by `e2e/mock/app-header.spec.ts`: direct `/support` → Back → `/account` by replace
(history length unchanged); `/login` with a session → `/account`, Back stays on `/account`;
`/account` → Support → Back → `/account`; `/notifications` → notification →
`/account#sessions` → Back → `/notifications` at the saved position; `/admin/users` → "Back to
app" → `/account`; anonymous `/terms` → "Home" → `/`.

## Notes for Next Session

- feat-296 changes `SIGNED_IN_HOME` to `/dashboard` (and the e2e expectations of
  `app-header.spec.ts` that name `/account`), and hides Back on `/dashboard`
  (`headerModel` needs a `dashboard` input then).
