# feat-282 · CSS cleanup in small portions

Tasks T22–T26 of [docs/plan/frontend-tasks.md](../../docs/plan/frontend-tasks.md). Branch `feat/fe-css-cleanup`, owner Blazheiko.

## State

All tasks T22–T26 done; ready for review.

## Changes

- **T22.** `playwright.visual.config.ts` + `e2e-visual/visual.spec.ts` (`pnpm --filter frontend test:visual`): 7 screens (login, home, account, support, admin users, audit log, open menu) × light/dark × desktop/phone = 28 full-page screenshots against the mock fixture; Google Fonts blocked; own build `dist-e2e-visual` (git-, ESLint- and Prettier-ignored); screenshots in the git-ignored `e2e-visual/__screenshots__/`. Not in `test:e2e`, `make check` or CI. Deterministic: baseline then a rerun without changes, 28 of 28 equal.
- **T23.** `src/assets/base.css` and `main.css` (create-vue boilerplate) removed with their import in `main.ts`. The `--vt-c-*` and `--color-*` tokens and `.green` were used nowhere; `margin`/`box-sizing` and the body font family were already in `styles.css`. Moved into `styles.css`: the body `line-height`, `font-size` (with `--app-font-scale`), `text-rendering` and font smoothing. Dropped on purpose: `* { font-weight: normal }` and the green `a` with `padding: 3px`. Visual result, reviewed by hand: 24 of 28 screenshots change slightly — buttons now show the weight their own styles set (`Sign In`, `Back`, header items were forced to normal), links lose the 3 px padding (the sign-in modal is 6 px shorter); the home page is unchanged. Baselines updated after that review.
- **T24.** `shared-components.css`: 37 of 43 classes unused (Notes/Calendar leftovers) — removed with their section comments; kept `badge`, `btn-primary`, `btn-secondary`, `btn-danger`, `form-field`, `form-input`; header comment corrected. 752 → 175 lines. Visual: 28 of 28 equal.
- **T25.** `styles.css`: 22 classes of the old chat removed, then `.contact` (found by a stricter check that counts only `class`/`:class` and string literals, not any word). 897 → 449 lines. Visual: 28 of 28 equal.
- Method (one-off, not committed): a list of the classes of a file not found in `src/**/*.{vue,ts}` and `index.html`, checked for dynamically composed names (none), then postcss removed the selectors using them, empty rules and at-rules, and keyframes nothing referenced.
- **T26.** Cold start (gzip, uk): 184 992 → 182 798 B; CSS 11.3 → 8.6 KB. Budget 189 000 → 186 500.
- Docs: `test:visual` in the scripts reference (both locales).

## Evidence of Completion

- `make check`: exit 0 (`check-cold-start-budget: /login max 178.5 KB (uk), budget 182.1 KB.`; frontend 1078 tests).
- `pnpm --filter frontend test:e2e`: 145 passed.
- `test:visual`: 28 passed after T24 and after T25 (against the baselines accepted after T23).

## Notes for Next Session

- Next feature for this owner: `feat-285` (UiModal), after `feat-283`.
