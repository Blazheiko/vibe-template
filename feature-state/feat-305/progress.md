# feat-305 — Contrast: `--on-accent`, `--accent-text` and the 6 × 2 test

Branch `ui-polish/feat-305`, based on `origin/feat/ui-polish` (`c8ba1bf9`). Plan:
`docs/plan/ui-polish-plan.md`, section `### feat-305`, decision Р15.

## State

Done. All four tasks of the plan, plus the compact PNG encoder asked for in the brief.

## What was done

1. **Tokens** (`packages/frontend/src/styles.css`):
    - `:root`: `--on-accent: #ffffff`, `--accent-text: var(--accent-hover)`;
    - `.dark-theme`: `--on-accent: #0d1620` (landing `--color-on-primary`),
      `--accent-text: var(--accent-color)`.
2. **Primary buttons → `--on-accent`**: `.auth-button` (`styles.css`, `auth-forms.css`),
   `UiButton` `primary`, `.btn-primary` (`shared-components.css`), account `.avatar-button`
   (`account-sections.css`) and `.badge-current` (`ActiveSessions.vue`).
   **Accent text → `--accent-text`**: the outline auth button (`.auth-button.secondary`),
   `.forgot-password` and `.auth-switch a` (rest and hover; hover is the underline).
3. **Hover rules** that set text to `--accent-color`/`--primary-color` now take `--accent-text`:
   `.close-modal` (`AuthModalShell.vue`), `.support-earlier-button` (`SupportView.vue`),
   `.btn-secondary` (`AdminKnowledgeBaseView.vue`), `.admin-header__back` and
   `.admin-sidebar__item` (`AdminLayout.vue`; the sidebar hover was `--accent-hover` background
   with `--accent-color` text, now `--accent-light` / `--accent-text` as the plan gives
   feat-295).
4. **Tests**:
    - `src/__tests__/contrast.spec.ts`: 6 palettes × 2 modes × 12 pairs (Р15 list: `--on-accent`
      on `--accent-color`/`--accent-hover`; `--accent-text`, `--text-primary`,
      `--text-secondary` on `--bg-primary`/`--bg-secondary` ≥ 4.5; outline/focused-field border
      and focus ring `--accent-color` on both backgrounds ≥ 3), the token definitions, and the
      style test: no light-mode `:hover` rule in `src/**/*.{css,vue}` sets
      `color: var(--accent-color | --primary-color)`.
    - `vite.palette.ts`: `resolveToken(tokens, name)` follows `var()` and fallbacks.
    - `e2e/mock/auth-contrast.spec.ts`: register choice (primary `--on-accent`, outline
      `--accent-text`, also on hover) and login links (`--accent-text` + underline on hover),
      light and dark.
    - No palette failed, so no colour changed and nothing derived had to be regenerated for
      the contrast itself.
5. **Compact PNGs** (brief): `scripts/generate-pwa-images.mjs` now encodes the resvg pixels
   itself (`encodePng`: RGB when opaque, per-row adaptive filter, zlib 9; lossless).
   Regenerated with `make pwa-images`; `pwa-images.spec.ts` green.

    | Images                   | feat-294 (resvg) | now       |
    | ------------------------ | ---------------- | --------- |
    | apple-splash-1290x2796   | 337 813 B        | 132 270 B |
    | apple-splash-1179x2556   | 308 097 B        | 123 566 B |
    | apple-splash-1170x2532   | 301 994 B        | 105 259 B |
    | splash-1080x2400         | 277 259 B        | 102 258 B |
    | 9 icons together         | 173 894 B        | 60 258 B  |
    | all 13                   | 1 399 057 B      | 523 611 B |

    Splash screens are still above the pre-feat-294 ~85 KB (those were 16-bit greyscale and
    partly the wrong size), but the precache is ~0.88 MB smaller than after feat-294.
6. Docs: `guide/your-project.md` (uk + en) names `contrast.spec.ts` next to
   `palette-consistency.spec.ts`.

## Files

`packages/frontend/src/styles.css`, `src/assets/auth-forms.css`, `src/shared-components.css`,
`src/components/ui/UiButton.vue`, `src/components/account/account-sections.css`,
`src/components/account/ActiveSessions.vue`, `src/components/auth/AuthModalShell.vue`,
`src/views/SupportView.vue`, `src/views/admin/AdminLayout.vue`,
`src/views/admin/AdminKnowledgeBaseView.vue`, `vite.palette.ts`,
`scripts/generate-pwa-images.mjs`, `public/icons/*.png`, `public/splash/*.png`,
`src/__tests__/contrast.spec.ts` (new), `src/__tests__/palette-consistency.spec.ts` (comment),
`e2e/mock/auth-contrast.spec.ts` (new), `documentation/{,en/}guide/your-project.md`.

## Evidence of Completion

- `make check`: green. frontend 102 files / 1384 tests, backend 273 / 3990, landing 6 / 103,
  api-playground 11 / 115, shared 30 / 30. `check-cold-start`: `/login` max 139.3 KB (uk),
  budget 141.1 KB (138.8 KB after feat-293; +0.5 KB is the CSS of the new tokens).
- `contrast.spec.ts`: 148 passed (RED first: 51 failed before the tokens and hover fixes).
- `pnpm --filter frontend test:e2e` (under the lock): 183 passed, 4 failed — the 4 known
  Firefox specs that cannot launch in this macOS sandbox (`mobile-layout` ×2, `vue.spec`,
  `install-app-firefox`). `e2e/mock/auth-contrast.spec.ts`: 4 passed.
- `pnpm docs:build && pnpm docs:verify`: passed.
- `test:visual`: baseline on `c8ba1bf9`, then on this branch: 24 identical, 4 differ —
  `login` and `account` in dark mode (desktop + phone): dark text on the primary buttons /
  avatar, outline-button text on the dark accent. Light screens stay within Playwright's
  per-pixel threshold (`--accent-text` = `--accent-hover`, close to the old link colour).
- `test:e2e:csp` not run: no change to `index.html`, scripts or CSP.

## Manual verification

Dark login modal (visual `login-dark-desktop` actual): "Sign In" has dark text on the light
ocean accent, the passkey outline button and links use the dark accent.
