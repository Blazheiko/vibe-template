# feat-299 — sign-in page and auth modals

Branch `ui-polish/feat-299`, based on `origin/feat/ui-polish` (`77067267`: feat-293…298, 300,
302, 304, 305). Plan: `docs/plan/ui-polish-plan.md`, section `### feat-299`; spec stories 18–20
and 60.

## State

Done. All four tasks of the plan.

## What was done

1. **`/` and `/login` follow the landing.** The page is `--surface-0` (the landing's
   `--color-bg`), the card `--surface-1` with a `--border-subtle` border and `--shadow-sm`. The
   main button ("Sign In") is filled in `--accent-color` with `--on-accent` text, the second one
   ("Create Account") is neutral (`--surface-1`, `--border-color`, `--text-primary`) and shows
   the accent in its border on hover, as the landing's `.button--secondary`. Feature tiles are
   `--surface-0` with an `--accent-light` icon; links `--accent-text`. Every hard-coded colour,
   the dark-mode overrides and the unused `.pwa-login-hint` styles are gone; sizes are rem.
   `min-height: 100%` kept (feat-293).
2. **Modals: one hierarchy, UiInput fields, no divider.** `assets/auth-forms.css` rewritten on
   tokens: main `.auth-button` filled (2.75rem, accent, `--on-accent`), `.auth-button.secondary`
   outlined (`--accent-color` border, `--accent-text`, feat-305), social buttons
   (`SocialAuthButtons.vue`) neutral (`--surface-1`, `--border-color`, `--text-primary`,
   2.5rem). The gap between neighbouring buttons is `--space-3` (12px, feat-293 had 10px). Every
   text field of `LoginForm`, `ForgotPasswordFlow`, `RegisterEmailForm`, `RegisterPhoneFlow`,
   `MfaChallengeForm` is `UiInput` (`:invalid` from the field error); auth-forms.css no longer
   styles inputs (the icons in the fields are gone). Checkboxes are native with `accent-color`
   (the custom `.checkmark` is removed). `AuthModalShell`: `--surface-1` panel, no
   `border-bottom` under the title, `--text-primary` title, tokenised close button.
3. **`AuthModalShell` is not moved onto `UiModal`.** Its markup (overlay, `.modal-header`,
   `.modal-content`, the always-mounted class-shown dialogs) is unchanged; only its styles.
   Noted in `components/ui/README.md`.
4. **Tests.** Unit `src/components/__tests__/auth-fields.spec.ts` (new: no raw text `<input>` in
   `components/auth/*.vue`, auth-forms.css has no input rules). e2e
   `e2e/mock/auth-look.spec.ts` (new, light + dark: page and card surfaces and both buttons of
   `/`; in the sign-in modal no header divider, `--surface-1` panel, `ui-input` fields, main →
   outlined → social colours, order and ≥ 8px gap, the main the tallest; register modal fields
   are `ui-input`). `test:visual` gained a `register` screen and answers two OAuth providers,
   so the sign-in modal screenshot shows the whole hierarchy. `register.spec.ts`: a comment only.

No public documentation describes the auth modal styles, so `documentation/` is unchanged.

## Files touched

`packages/frontend/`: `src/views/Login.vue`, `src/assets/auth-forms.css`,
`src/components/SocialAuthButtons.vue`, `src/components/auth/{AuthModalShell,LoginForm,
ForgotPasswordFlow,RegisterEmailForm,RegisterPhoneFlow,MfaChallengeForm}.vue`,
`src/components/ui/README.md`, `src/components/__tests__/auth-fields.spec.ts` (new),
`e2e/mock/auth-look.spec.ts` (new), `e2e/mock/register.spec.ts`, `e2e-visual/visual.spec.ts`.

## Evidence of Completion

- Baseline `./init.sh` on `77067267` + the visual-spec commit: `make check` green.
- `make check` after: format, typecheck, lint, bundle graph green; tests: frontend 117 files /
  1564 tests passed, landing 103, api-playground 115, backend and shared green. (One run ended
  on a vitest teardown error `onUserConsoleLog` attributed to `DashboardView.spec.ts`, which
  this ticket does not touch; see the final run below.)
- Cold start `/login` (uk, gzip): **130.6 KB before → 129.5 KB after**, budget 141.1 KB.
- e2e narrow (auth-look, auth-contrast, login, register, forgot-password, modal-state,
  modal-keyboard, mfa, passkeys, page-scroll, locale, font-scale, oauth-link): 114 passed;
  `auth-look` 18/18 with `--repeat-each 3`.
- Full `pnpm --filter frontend test:e2e`: 239 passed, 4 failed — all four are Firefox
  `browserType.launch: Failed to launch the browser process` (`mobile-layout` ×2, `vue.spec`,
  `install-app-firefox`), the known local noise; no Chromium/WebKit failure.
- `test:visual` (40 screens): baseline on the base; after, exactly 12 differ — `login`,
  `register`, `home` in light/dark × desktop/phone — the other 28 identical. PNGs not committed.
- After merging `origin/feat/ui-polish` (`74e3e319`, feat-303): `make check` green (frontend
  1574 tests passed), cold start 129.7 KB of 141.1 KB; the narrow auth specs above plus
  `dashboard.spec.ts`: 127 passed.
- Manual check of the golden path: the after screenshots of `/` (light desktop, dark phone) and
  the sign-in modal (light desktop) were looked at: filled Sign In, outlined passkey, neutral
  Google/GitHub, no divider under the title, neutral fields with the accent focus.
