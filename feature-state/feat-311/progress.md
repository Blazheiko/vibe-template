# feat-311 · Decompose MenuButton: progress

Branch: `refactor/feat-311-menu-button` (from `main` `5b9636af`). Plan: `docs/plan/feat-311-plan.md`.

## Current state

Implemented, checks green; ready for review.

## Files

- `packages/frontend/src/components/menu/MenuGroup.vue` (new): one controlled accordion section (props `open`, `label`, `icon`; event `toggle`; own `useId`; `inert`; height animation; items through the slot; the group styles).
- `packages/frontend/src/components/menu/menu-items.ts` (new): `GROUP_ICONS`, `ITEM_ICONS`, `NAVIGATION_ITEMS`, `LEGAL_ITEMS`; SVG paths copied unchanged.
- `packages/frontend/src/components/menu/__tests__/MenuGroup.spec.ts` (new): 6 tests.
- `packages/frontend/src/components/MenuButton.vue`: 721 → 460 lines; the groups through `MenuGroup`, the Navigation and Legal items from data, `groupIds` and the group styles removed, the Russian comments of the script and template translated.

## Evidence of Completion

- `./init.sh` on `5b9636af` (baseline): green.
- `make check`: green; frontend 130 files / 1831 tests, backend 273 / 4001, landing 6 / 103.
- `pnpm --filter frontend test:e2e`: 268 passed, 4 failed. The 4 are the Firefox specs that cannot launch on this machine (`sandbox_extension_issue_file_to_process … Operation not permitted`): `vue.spec.ts`, two in `mobile-layout.spec.ts`, `mock/install-app-firefox.spec.ts`. They fail the same way since feat-307.
- Existing tests unchanged and green: `MenuButton.spec.ts`, `AppHeader.spec.ts`, `navigation-whitelist.spec.ts`, e2e `header-keyboard`, `app-header`, `logout-kept`, `install-app-*` (Chromium, WebKit), `dashboard`, `admin-roles`.
- `MenuGroup.spec.ts`: removing `@click.stop` from the header fails "does not reach the menu around it" (mutation check).
- Markup unchanged: a temporary Vitest spec dumped the open menu's `.menu-container` before and after (en/uk × Dashboard on/off × light/dark; each group toggled; the "sign-out did not finish" state). After dropping `data-v-*`, the `useId` values and the developer comments, the 6672 lines are identical.
- Look unchanged: a temporary Playwright spec (mock build) took screenshots of the open menu before and after (light/dark × 1280 and 390 px × Navigation, Account, Legal, none open, focus on a header); all 20 are byte-identical PNGs. Both temporary specs were deleted, not committed.
- Not done: a by-hand check on a real phone; the screenshots and the keyboard e2e stand for it.

## Findings (out of scope, kept)

- "Support" is in both Navigation and Legal (`menu-items.ts`).

## Notes for Next Session

Review, merge, then a "Mark feat-311 done" PR.
