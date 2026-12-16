# feat-468: admin routes from ADMIN_PAGES + i18n

Task list: docs/plan/template-simplification-f6-tasks.md (section feat-468).

## State

- Done 2026-12-16. `ADMIN_PAGES` entries carry `path`, `name`, `labelKey` (`admin.pages.*`), `icon`, `permission` and a lazy `component`; `ADMIN_ROUTES` builds the children of `/admin` from them (`router/index.ts` has no hand-written admin route). The `support` module's two slots became one: the `admin-routes` slot is gone (router, `module.json`, `module-boundary.spec.ts`), `supportModuleAdminPages` carries the knowledge base with its component. Route names and `meta.permission` are unchanged.
- The strings of AdminUsers, AdminHistoryOnline, AdminUserOnline, the filter bar, the user detail modal and the role / MFA-reset dialogs moved to `admin.*` in en, uk and pl (795 keys, was 688). `role-options.ts` now returns keys (`roleLabelKey`, `roleChangeErrorKey`, `disabledReasonKey`). AdminKnowledgeBase and the audit log were already translated.

## Evidence of Completion

- `make check`: exit 0 (frontend 2163 tests, backend 4632, landing 103); i18n 795 keys agree; `/login` 145.4 of 147.5 KB (was 143.4: the `admin.*` strings are in the locale chunk of the cold start; within the budget, not raised).
- `pnpm --filter frontend test:e2e` (mock): 278 passed on the second run. The first run failed 2 `mobile-layout` tests with `ERR_CONNECTION_REFUSED` on `localhost:5173`; they passed alone (2/2) and in the second full run: environment flake.
- `pnpm docs:build && pnpm docs:verify`: passed (frontend index, roles-capabilities, backend architecture, both locales).
- `admin-pages.spec.ts` (+5): one child route per page with its name, path and permission; no duplicate names or paths; the route names kept; every page registered in the router, the knowledge base only with its module; every page named in every language. `role-options.spec.ts`: keys and a text in en/uk/pl for each. The `locales.spec.ts` same-as-English list got the technical column names (ID, Email, User Agent, IP) and, for pl, Administrator / Online / Offline.
- `base` project: no `support` import left in `admin-pages.ts` or the router; `verify-modules` clean; `check-i18n` exit 0 (89 unused module keys).
- Not clicked through in a browser; mock-e2e (admin-tables, admin-roles, admin-users, admin-mfa-reset, ...) renders the pages.

## Notes for Next Session

- A new admin page: one entry in `ADMIN_PAGES` (+ the `admin.pages.<name>` key in three locales); a module adds it at its `admin-pages` slot. The menu icon is still drawn by `AdminLayout.vue` per `icon` name.
