# feat-297 — The rest of the design tokens, global style dedup, `UiButton` sizes

Branch `ui-polish/feat-297`, based on `origin/feat/ui-polish` (`0249a5bd`: feat-293, 294, 295,
302, 304, 305). Plan: `docs/plan/ui-polish-plan.md`, section `### feat-297`, decision Р9.

## State

Done. All four tasks of the plan.

## What was done

1. **Duplicates of `App.vue` moved into `styles.css`** (the plan's `App.vue:215–279`, found by
   content): the second `*` reset, `html, body`, `html { font-size }`, `body`, `a`, `h1–h6`,
   `img, svg`, form-control font inheritance, the phone `body`/heading sizes, the second
   `.loader` and `@keyframes rotation`, and the `:root` variables (`--app-font-size`,
   `--app-font-scale`, `--glass-*` incl. dark). Where both copies set a property, the value
   App.vue applied (it came later in the cascade) is kept, so the dedup changes no pixels
   (`test:visual`). Unused `--box-shadow`, `--border-radius`, `--content-max-width` and the
   `.container` class were dropped. `App.vue`'s `<style>` keeps only the app shell.
2. **The rest of the Р9 tokens** in `styles.css` `:root`: spacing `--space-1…12`
   (4/8/12/16/20/24/32/48, rem), type `--font-size-xs…2xl` (12/13/14/16/18/22/28, rem),
   `--font-weight-regular/medium/semibold`, `--line-height-tight/snug/base`, radii by role
   `--radius-card` 16 / `--radius-control` 10 / `--radius-badge` 8 (`--card-radius` and
   `--badge-radius` now point at them), motion `--duration-fast` 120ms, `--duration-base`
   180ms, `--ease-standard`, and a `prefers-reduced-motion` block (durations 0, no
   transitions). Shadows stay `--shadow-*`. No token renamed. The `calc(Npx *
var(--app-font-scale))` sizes of `styles.css` became rem tokens.
3. **`UiButton`**: `size` `sm`/`md`/`lg` (default `md`, rem heights) and `variant="ghost"`;
   styled from the tokens (`--radius-control`, `--focus-ring`, hover fills).
   `SignInSecurity.vue`: its seven buttons (they had unstyled `primary-button` /
   `secondary-button` / `danger-button` classes) are `UiButton`; the recovery-codes download
   stays a link, drawn like a secondary button.
4. Tests (below); `components/ui/README.md` describes the new API and the scale.

## Files touched

`packages/frontend/`: `src/styles.css`, `src/App.vue`, `src/components/ui/UiButton.vue`,
`src/components/ui/README.md`, `src/components/account/SignInSecurity.vue`; tests
`src/components/ui/__tests__/UiButton.spec.ts`, `src/__tests__/design-tokens.spec.ts` (new),
`e2e/mock/font-scale.spec.ts` (new).

## Evidence of Completion

- `./init.sh` baseline on `0249a5bd`: green.
- `make check`: green. Frontend unit tests 109 files / 1487 tests passed (incl. the new
  `design-tokens.spec.ts`, the `UiButton` sizes/ghost cases and `contrast.spec.ts`).
- **Cold start** (`check-cold-start`, `/login`, uk): 129.2 KB of the 141.1 KB budget (132 174 B
  ≈ 129.1 KB before).
- `pnpm --filter frontend test:e2e` (full, under the lock): 215 passed, 4 failed: the four
  Firefox specs that cannot launch in this macOS sandbox (`mobile-layout` ×2, `vue.spec`,
  `install-app-firefox`), a known environment issue. The new `e2e/mock/font-scale.spec.ts`
  (font size 14 → 20: `--space-4` 14 → 20 px, `--space-12` 42 → 60, `--font-size-base`
  12.25 → 17.5, `--font-size-2xl` 24.5 → 35) is green, as are `mfa`, `page-scroll`,
  `first-frame` and `auth-contrast`.
- `test:visual`: baselines on `0249a5bd`, then compared: 24 same, 4 differ, all `account`
  (light/dark × desktop/phone): the `UiButton`s there now use the md size (14 px, weight 500,
  radius 10). The global-style dedup changed no screen. PNGs not committed.
- No `documentation/` page describes the frontend tokens or `UiButton`, so no docs build was
  needed.

## Manual verification (golden path)

Covered by the e2e above: at a 20 px font size the login page's spacing and type grow by
20/16; `/account` renders the security card with `UiButton`s (the `test:visual` screenshot).

## Notes for Next Session

- `--app-font-scale` is still used by 13 components (`calc(Npx * var(--app-font-scale))`);
  their screen tickets can switch them to `--font-size-*`.
