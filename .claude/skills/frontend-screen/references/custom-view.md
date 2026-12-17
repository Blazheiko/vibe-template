# A page without a resource

For a page that is not the list-and-form of a resource (a dashboard, a settings page, a static or
informational page): `pnpm gen:screen` does not apply. Source of truth: "Where to change the code"
in `documentation/en/frontend/architecture.md`, the data layer in
`docs/adr/0010-frontend-data-layer.md` and `packages/frontend/src/composables/README.md`. Living
models in the base profile: `packages/frontend/src/views/NotificationsView.vue` (data, its spec in
`views/__tests__/NotificationsView.spec.ts`) and `packages/frontend/src/views/DashboardView.vue`.

Each step is done when its check holds.

1. **Files.** The page in `views/` (PascalCase, `…View.vue`), its pieces in `components/`, shared
   state in `stores/`, logic in `composables/use<Name>.ts`. Done: the view holds layout, the logic
   sits in composables.
2. **Route** in `router/index.ts` with a lazy `component: () => import('@/views/<Name>View.vue')`
   and its `meta` (`requiresAuth`, `public`). Done: `pnpm --filter frontend check:cold-start` stays
   within budget (the `/login` chunk did not grow).
3. **Data** through the data layer (`useApiQuery`, `useApiForm`, `usePagedList`) over a shared
   contract, types with `import type`; no validation schema enters the bundle. Done:
   `pnpm check:bundle-graph` passes.
4. **Texts** in `locales/` (`en.ts`, `uk.ts`, `pl.ts`), every key in all three. Done:
   `pnpm check:i18n` passes.
5. **Navigation**: a menu item in `components/menu/menu-items.ts` or a dashboard card in
   `components/dashboard/dashboard-cards.ts`, where the user says the page is reached from.
6. **Tests.** A unit spec in `views/__tests__/`; a mock e2e spec in `packages/frontend/e2e/mock/`
   for what a user sees, its API answers through `mockContract`. Done: `make check` and
   `pnpm --filter frontend test:e2e` pass; screenshots go in the PR.
