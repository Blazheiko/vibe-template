# feat-312 · MenuButton decomposition review fixes: progress

Branch: `fix/feat-312-menu-review` (from `main` `7cafaf83`). Source: the code review of feat-311 (#987): Standards and Spec axes.

## Current state

Implemented, checks green; ready for review.

## Fixes

| Review finding                                                    | Fix                                                                                                                                                                        |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Duplicated Code: one 9-line `<svg>` block × 4 in `MenuButton.vue` | `components/menu/MenuItemIcon.vue` (same markup)                                                                                                                           |
| Duplicated Code: the identical Navigation/Legal `v-for` buttons   | `components/menu/MenuLinkItem.vue`; the click stays in the menu (`@click="goTo(item.path)"`)                                                                               |
| Mysterious Name: `ITEM_ICONS.darkMode` / `lightMode`              | renamed `moon` / `sun`                                                                                                                                                     |
| Primitive Obsession: `labelKey: string`, `path: string`           | `labelKey: MenuLabelKey` (`` `menu.${keyof en.menu}` ``); `menu-items.spec.ts` checks every path resolves to a route (not NotFound) and every label has a text in en/uk/pl |
| Russian CSS comments left in `MenuButton.vue`                     | translated                                                                                                                                                                 |
| Plan T3/T4 ticks overstated; comparison not re-checkable          | `docs/plan/feat-311-plan.md`: the 350–400 target and the manual check are unticked with the reason; section 6 records how to re-run the before/after comparison            |

`MenuButton.vue`: 460 → 412 lines.

## Evidence of Completion

- `make check`: green; frontend 1859 tests, backend 4001, landing 103. Lint: 0 errors; the 3 warnings are in the untouched `e2e/mock/notifications.spec.ts` and `page-scroll.spec.ts`.
- `pnpm --filter frontend test:e2e`: 268 passed, 4 failed. The 4 are the Firefox specs that cannot launch on this machine (sandbox): `vue.spec.ts`, two in `mobile-layout.spec.ts`, `mock/install-app-firefox.spec.ts`.
- Mutation checks:
    - `/about` → `/abuot` fails `menu-items.spec.ts`;
    - `labelKey: 'menu.abuot'` fails vue-tsc (TS2820).
- No visible change, by the method in `docs/plan/feat-311-plan.md` §6, against `main` `7cafaf83`:
    - the markup is identical: 6672 lines, empty diff;
    - the 20 screenshots (light/dark × 1280 and 390 px × each group, none open, header focus) are byte-identical.
- Existing tests unchanged: `MenuButton.spec.ts`, `AppHeader.spec.ts`, `navigation-whitelist.spec.ts`, `MenuGroup.spec.ts`, menu e2e.

## Notes for Next Session

Merge, then a "Mark feat-312 done" PR.
