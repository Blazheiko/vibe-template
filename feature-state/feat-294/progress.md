# feat-294 — Palette `ocean` by default, derived files and Mode/Palette labels

Branch `ui-polish/feat-294` (integration branch `feat/ui-polish`). Plan:
`docs/plan/ui-polish-plan.md` § feat-294, decisions Р2, Р3, Р15.

## State

Implementation complete; all tasks of the plan done.

1. `DEFAULT_COLOR_THEME = 'ocean'` (`packages/shared/src/enums/preferences.ts`); store and shared
   tests updated (explicit choices use `lavender` so they differ from the default); e2e-live
   `account-profile.spec.ts` expects `ocean` for a user with no palette.
2. `styles.css`: `--accent-*` and `--bg-primary` only in `[data-theme]`; ocean/mint/rose/sunset
   darkened per Р15 (`#4a79a0`, `#3a825c`, `#a75f78`, `#ac6238`), `--accent-light/medium`
   recomputed. Dark palette rules also match `.dark-theme [data-theme='…']`.
3. `vite.palette.ts` (new) reads palettes from `styles.css`; `vite.product.ts` fills
   `<html data-theme>`, `theme-color` (light + dark), `msapplication-TileColor` and the manifest's
   `theme_color` / `background_color` from `DEFAULT_COLOR_THEME`.
4. `AccountAppearanceSettings.vue`: swatches are `<span class="theme-swatch" data-theme>`; hex map
   removed; palette names in locales; group has the legend "Palette".
5. `palette-consistency.spec.ts` (roles of landing, browserconfig, SVG sources);
   `scripts/generate-pwa-images.mjs` + `make pwa-images` (dev dep `@resvg/resvg-js`), all 13 PNGs
   regenerated; `pwa-images.spec.ts` samples their pixels (±2) with `src/__tests__/png.ts`.
6. Labels per the table in en/uk/pl (keys unchanged) + `paletteNames`, `palette`.
7. Docs: `backend/account.md` (rose → ocean), `guide/your-project.md` (where PWA colours and
   icons come from), both locales.

## Files

- shared: `src/enums/preferences.ts`, `test/profile.test.js`
- frontend: `index.html`, `vite.product.ts`, `vite.palette.ts` (new), `tsconfig.node.json`,
  `package.json` (+ script, dev dep), `scripts/generate-pwa-images.mjs` (new), `src/styles.css`,
  `public/browserconfig.xml`, `public/splash/splash.svg`, `public/icons/*.png`,
  `public/splash/*.png`, `src/components/account/AccountAppearanceSettings.vue`,
  `src/components/account/account-sections.css`, `src/locales/{en,uk,pl}.ts`
- frontend tests: `src/__tests__/{vite-product,palette-consistency,pwa-images}.spec.ts`,
  `src/__tests__/png.ts`, `src/locales/__tests__/mode-palette-labels.spec.ts`,
  `src/components/__tests__/MenuButton.spec.ts`, `src/views/__tests__/UserAccount.spec.ts`,
  `src/stores/__tests__/preferences.spec.ts`, `e2e/mock/default-palette.spec.ts`,
  `e2e-live/account-profile.spec.ts`
- landing: `index.html`, `src/styles/tokens.css`
- `Makefile` (`pwa-images`), `pnpm-lock.yaml`
- documentation: `backend/account.md`, `guide/your-project.md` (+ `en/`)

## Deviations / decisions

- Dark `theme-color` keeps its role (light `--accent-hover`, the value it had); the plan names
  only the light one.
- The default-palette e2e reads expected values from the page's computed custom properties
  (the e2e tsconfig cannot import `vite.palette.ts`); the file-level check against `styles.css`
  is `vite-product.spec.ts`.
- Splash PNGs: the old ones were 16-bit greyscale, two of wrong size (1168x2532, 1080x2341); the
  new ones are exact-size RGBA, ~300 KB each instead of ~85 KB (they are in `PRECACHE_FILES`).
- The badge has no palette colour (white on transparent): regenerated, not pixel-checked.

## Evidence of Completion

Run on 2026-11-30, macOS, on top of `origin/feat/ui-polish` 02829268 (nothing newer to merge).

- `make check`: exit 0. frontend vitest 1224 passed (100 files), backend 3989 passed, landing
  103, api-playground 115, shared `node --test` 30 pass / 0 fail / 0 skipped;
  `check-bundle-graph` OK; `check-cold-start-budget: /login max 138.4 KB (uk), budget 141.1 KB`
  (this ticket adds no JS to the entry; the budget counts JS/CSS only).
- `pnpm --filter frontend test:e2e` (under the e2e lock): 164 passed, 4 failed. The 4 are all
  Firefox (`vue.spec.ts`, `mobile-layout.spec.ts` x2, `mock/install-app-firefox.spec.ts`):
  `browserType.launch: Failed to launch the browser process` (macOS sandbox,
  `sandbox_extension_issue_file_to_process ... Operation not permitted`), an environment
  failure, not this change. New `mock/default-palette.spec.ts`: 3 passed;
  `mock/account-profile.spec.ts`: 4 passed.
- `pnpm --filter frontend test:e2e:csp`: enforce 7 passed, report-only 7 passed. Needs a local
  backend `.env` (own DB `itvibe_template_feat294`, migrated) and
  `VITE_AUTH_PHONE_ENABLED=true AUTH_PHONE_ENABLED=true AUTH_STRICT_REGISTRATION=false`: the
  registration test clicks the e-mail tab and expects a session; with the `.env.example`
  defaults it fails before any CSP check (pre-existing, unrelated).
- `make test-e2e-landing`: 36 passed.
- `pnpm docs:build && pnpm docs:verify`: build OK, `verify-dist: all checks passed`.
- `test:visual`: baselines on 02829268, compared after: 26 of 28 differ, 2 equal (dark home on
  desktop and phone). Expected: the default palette is now ocean instead of rose, so every
  screen shown in the default palette changes its accent (checked by eye: dark account page in
  ocean). PNGs not committed.
- Mutation check: a splash SVG/PNG with the old ocean `#4E7FA8` fails
  `palette-consistency.spec.ts` and `pwa-images.spec.ts` (5 failures).

### Golden path (manual)

Anonymous `/` → `<html data-theme="ocean">`, `theme-color`/TileColor/manifest from the ocean
palette (e2e `default-palette.spec.ts`); `/account` in dark mode → the Palette group, each
swatch the dark accent of its palette on the dark surface of the page.

## Notes for Next Session

feat-304 and feat-305 build on this: see the shared notes file `notes/feat-294.md`.
