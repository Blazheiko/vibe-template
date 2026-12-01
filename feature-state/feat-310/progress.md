# feat-310 — UI polish review fixes, third round

Owner: Blazheiko. Branch: `fix/feat-310-ui-polish-review-3`. Registry PR #983 (merged).

Source: the third implementation review of feat-293…feat-305 on main after #981, verdict
REQUEST CHANGES, three findings. The review confirmed the feat-309 fixes of the support send
queue, the invalid-field focus ring and the separate MFA/passkey requests.

## State

All three findings fixed with regression tests; each new test fails without its fix.

1. **High — a deleted support chat could come back.** A history read that started before the
   deletion and was answered after it wrote the old messages back. A successful deletion now aborts
   the read in flight (`historyResource.state.abortController`); its loader sees the abort and drops
   the answer. A failed deletion leaves the read alone.
   Files: `packages/frontend/src/stores/support.ts`, `stores/__tests__/support.spec.ts`.
2. **Medium — Back after a large gap lost the position (15 679 px in Chromium).** The view split the
   list into two `v-for`s around the gap, so a row moving across it got a new DOM node and the
   browser's scroll anchoring could not hold it. The store now builds one ordered `rows` list (items
   and gap markers, stable keys `<id>` / `gap-<floor>`), rendered by one `v-for`. New mock e2e in
   `e2e/mock/page-scroll.spec.ts`: 130 new notifications, Back below the first page → the gap is
   shown, the row stays within 10 px, «Показати пропущені» fills the gap. Against the old view it
   fails with exactly 15 679 px.
3. **Medium — a second gap dropped the original tail.** `keepTailBelow()` kept only the part above
   the old gap. Now `gaps` is a list, newest first, each with its own cursor; a new unclosed gap is
   prepended and every loaded segment stays; `fillGap(gap)` fills one gap; a read again that reaches
   the list closes the gaps it goes past and moves the cursor of one it goes into. The unit test that
   pinned the old behaviour is rewritten.
   Files: `stores/notifications.ts`, `views/NotificationsView.vue`, both specs.

## Evidence of Completion

- Focused: `vitest` support 23, notifications 33, NotificationsView 11 — passed; without the fixes
  the support test fails, and the e2e scenario fails with 15 679 px.
- `pnpm exec playwright test mock/page-scroll.spec.ts --project=mock -g "notification history"`:
  6 passed; the new test `--repeat-each=3`: 3 passed.

- `make check`: green (frontend 1825 tests, backend 4001, shared 162, landing 103, api-playground
  115, documentation 26).
- `pnpm --filter frontend test:e2e`: 268 passed; 4 failed, all Firefox specs that cannot launch on
  the dev machine (known).
- Golden path (via the tests above): clear the support chat while its history loads → it stays
  empty; 130 new notifications, Back below the first page → same position, a gap marker, «Показати
  пропущені» fills it; a second large gap → both segments stay.

## Notes for Next Session

Open the implementation PR, merge after green CI, then the
"Mark feat-310 done" PR.
