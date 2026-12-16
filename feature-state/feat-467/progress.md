# feat-467: UiDataTable

Task list: docs/plan/template-simplification-f6-tasks.md (section feat-467).

## State

- Done 2026-12-16: `components/ui/UiDataTable.vue` (+ README row), used by AdminUsers, AdminHistoryOnline and the audit log.

## Evidence of Completion

- `make check`: exit 0 (frontend 2126 tests, backend 4632, landing 103); `/login` 143.5 of 147.5 KB; i18n 688 keys.
- `pnpm --filter frontend test:e2e` (mock): 278 passed, 0 failed (admin-tables: one density, sticky header, one page header; mobile-layout; page-scroll). The one-line lint fix after it (`String(value)` only for primitives) was covered by `UiDataTable.spec.ts` and the admin specs, not by a second e2e run.
- `UiDataTable.spec.ts` 9 tests: columns and cells, `cell-<key>` and `row` slots, hidden label, skeleton + status while loading, empty state, clickable rows (focus, Enter), "Load more" busy, footer order.
- View specs keep their assertions; selectors moved to the table's own (`.table-wrap` -> `.ui-data-table`, `.load-more-btn` -> `[data-testid="users-load-more"]`, `.load-more-wrap button` -> `history-load-more`); the audit specs needed none (`testId="audit"` gives `audit-loading|empty|load-more`).
- Scope kept to display: no sorting, filtering, requests, URL, selection. `/login` size unchanged (the component is in lazy admin chunks).
- LOC: the three views 834 -> 787 (-47); the component is 238 (with its styles). The admin.css table rules stay: the knowledge-base and online-users tables still use them.
- Golden path by hand: not clicked in a browser; the mock-e2e above renders all three tables.

## Notes for Next Session

- A table in a view: columns array, `:rows`, `:row-key`, `test-id`; cell slots only where a cell is not the plain field. A row with a detail row uses the `row` slot and keeps `class="admin-table__row"` for the pointer and hover.
