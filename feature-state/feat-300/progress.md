# feat-300 — `/support` and `/notifications` (spec story 61)

Branch `ui-polish/feat-300`, based on `origin/feat/ui-polish` (59aad8ad).

## Current state

Done. Both pages use `UiPageHeader`, their content sits in a card on `--surface-1`, loading
shows skeletons (not spinners or text) and an empty list shows an empty state. The scroll
contract Р1 is unchanged: `/support` keeps `meta.ownScroll` (only `.support-messages`
scrolls, the input stays in the window); `/notifications` is a normal page scrolling in
`.app-main`.

## What was done

- New primitives `UiSkeleton` (`shape` line/block/circle, `width`, `height`; decorative, no
  shimmer under reduced motion) and `UiEmptyState` (`title` h2/h3, `description`, slots `icon`,
  `actions`), with unit tests; listed in `components/ui/README.md`.
- `NotificationsView`: `UiPageHeader` with "Mark all as read" (`UiButton sm`), tabs and list
  in one card, skeleton rows while the first page loads (`notifications-loading`,
  `role=status`, `aria-busy`), empty state with a hint per tab, error with retry, "Show more"
  as `UiButton`. Tab active text uses `--accent-text`, unread count is a pill.
- `SupportView`: `UiPageHeader` (title, subtitle, "Clear history" `UiButton` with icon) instead
  of `.tool-header`; the chat in a card; skeleton bubbles while the history loads
  (`support-loading`); empty state (`support-empty`, h2 — was h3 — and a primary start
  button); bubbles on tokens (user `--accent-color`/`--on-accent`, assistant `--surface-2`);
  input on `--surface-0` with an accent focus; error on `--danger-*` tokens; typing/caret
  animations off under reduced motion. Unused `embedded` prop removed.
- `UiIcon`: `message-circle`, `send`, `trash`. Global `.visually-hidden` in `styles.css`.
- Locales en/uk/pl: `notifications.emptyHint`, `emptyUnreadHint`, `loading`.
- `test:visual`: new `notifications` screen.

## Files touched

- `packages/frontend/src/components/ui/UiSkeleton.vue`, `UiEmptyState.vue`, `UiIcon.vue`,
  `README.md`, `__tests__/UiSkeleton.spec.ts`, `__tests__/UiEmptyState.spec.ts`
- `packages/frontend/src/views/SupportView.vue`, `NotificationsView.vue`,
  `__tests__/SupportView.spec.ts`, `__tests__/NotificationsView.spec.ts`
- `packages/frontend/src/styles.css`, `src/locales/{en,uk,pl}.ts`
- `packages/frontend/e2e/mock/support.spec.ts`, `e2e-visual/visual.spec.ts`

## Evidence of Completion

- `./init.sh` baseline before changes: exit 0 (frontend 1527 tests, backend 3990, landing 103).
- `make check` after the changes: exit 0 — frontend 111+2 files / 1539 tests passed, backend
  273 files / 3990 passed, landing 103, api-playground 115; `/login` cold start 130.1 KB (uk)
  of 141.1 KB (unchanged: both pages are lazy routes).
- Narrow e2e (`support`, `notifications`, `page-scroll`, `font-scale`, `mobile-layout`,
  `app-header`): 63 passed, 2 failed (Firefox cannot launch in this sandbox).
- Full `pnpm --filter frontend test:e2e`: 229 passed, 4 failed — the 4 known Firefox launch
  failures (`mobile-layout` ×2, `vue.spec`, `install-app-firefox`), environment only.
  `page-scroll.spec.ts` (feat-293 criteria) green.
- `test:visual` before (baseline on 59aad8ad + the new notifications screen) / after: 24/36
  identical; 12 differ as intended — `support`, `notifications`, `menu` (shot on
  /notifications) × light/dark × desktop/phone. PNGs not committed.
- Manual golden path (from the visual screenshots): empty support shows the page header, the
  card and the "How can we help?" state with the start button; empty notifications show the
  header, tabs and the empty state; phone width keeps the support input in the card with the
  subtitle and button label hidden.

## Notes for Next Session

Nothing left. Possible small merge conflicts with feat-298 in `UiIcon.vue`, the ui README table
and `styles.css`.
