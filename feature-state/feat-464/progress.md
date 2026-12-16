# feat-464: migrate the four lists to usePagedList

Task list: docs/plan/template-simplification-f6-tasks.md (section feat-464).

## State

- Done 2026-12-16: AdminUsers, AdminHistoryOnline, the audit log (`useAuditLogQuery`) and the active sessions (`useActiveSessions`) read through `usePagedList`. Notifications and the support chat stay as they are.
- `usePagedList` got two changes the migration needed: the error is cleared when a read starts, and `reset()` (aborts and shows nothing; the audit log uses it when `audit.read` is lost).

## Evidence of Completion

- `make check`: exit 0 (frontend 2117 tests, backend 4632, landing 103); `/login` 143.5 of 147.5 KB; i18n 688 keys.
- `pnpm --filter frontend test:e2e` (mock): 278 passed, 0 failed.
- Behaviour assertions of the existing specs are unchanged (AdminUsersView 7, AdminAuditLogView 13, ActiveSessions 12); only the mock seam moved from `@/utils/api` to `callApi` (and `error: null` on the faked pages, as a real `ApiResponse` has it). A new spec for AdminHistoryOnlineView (5 tests), which had none; usePagedList specs 19.
- No local cursor state left in the four: no `nextCursor` / `loadingMore` / generation counter in the views or composables (`grep generation` empty in them); `nextCursor` stays in `usePagedList`, the notification store and the support chat.
- LOC (production, lines of the files): the four 1080 -> 905 (-175); the core from feat-462 is 418 (`useApiQuery` 174, `usePagedList` 244, with comments). So the plan's "less than before together with the core" is not met yet (1323 vs 1080); `useApiQuery` has no consumer until feat-465/466, and every further list screen adds only its own lines.
- Golden path by hand: not run in a browser; covered by the mock-e2e admin specs (admin-users, admin-audit-log, admin-tables) and the unit specs above (first page, "more", filter change drops the old answer, `invalid_cursor` once, role change re-read, losing `audit.read`).

## Notes for Next Session

- A list view keeps the form filters apart from the applied ones (`applied` ref): `search()` reads again when nothing changed. `list.items` / `list.extras` are writable for local edits (role change, ended session) followed by a quiet `reload()`.
