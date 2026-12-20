---
name: frontend-screen
description: >
    Adds a frontend screen (a list with a form to create and edit and a confirmation to delete) for
    a resource of this project: runs pnpm gen:screen over the contract that pnpm gen:resource wrote,
    which generates the view on the data layer (usePagedList, UiDataTable, useApiForm), its route,
    the texts in the three locales, a unit spec and a mock e2e spec, then shapes the screen to the
    request (columns, fields, menu entry, translations). Use it when the user asks to add, build or
    create a screen, page, list, table or CRUD UI for a resource ("add a page for X", "I need a UI
    for Y"), and for a page without a resource (a dashboard, a settings or static page). A question
    about how screens are built ("how do I add a screen?") is answered from the tutorial without
    generating anything or starting a feature.
---

# Frontend screen

Sources of truth, verified against the code — if they and this skill disagree, they win; tell the
user the skill is stale:

- the generator and its page: `scripts/gen-screen.mjs`, `documentation/en/frontend/adding-a-screen.md`
  (UA twin under `documentation/frontend/`);
- the data layer: `docs/adr/0010-frontend-data-layer.md`, `packages/frontend/src/composables/usePagedList.ts`,
  `packages/frontend/src/composables/useApiForm.ts`, `packages/frontend/src/composables/useApiQuery.ts`;
- the table and the other primitives: `packages/frontend/src/components/ui/README.md`;
- living screens in the base profile: `packages/frontend/src/views/admin/AdminUsersView.vue` (list,
  filters, `UiDataTable`), `packages/frontend/src/components/admin/RoleChangeDialog.vue` (a form on
  `useApiForm`), `packages/frontend/src/views/admin/AdminAuditLogView.vue` (a list with rows that
  open).

Code style: 4 spaces, single quotes, no semicolons, 100 columns; Prettier formats everything.

## Step 0: Process (AGENTS.md)

- **A question only reads.** "How do I add a screen?": answer from the tutorial, no
  `pnpm gen:screen`, no branch, no registry row. Generate only when the user asks for the screen.
- New work is a `feat-XXX` feature on its own branch from `origin/dev`: the first commit sets its row
  in `feature_list.json` to `in_progress` and adds `feature-state/<feat-id>/progress.md`
  (`docs/agents/workflow.md`). Not on `main` or `dev`.
- The Ukrainian and English pages change together when a public page changes.

A page that is not the list-and-form of a resource (a dashboard, a settings or static page) skips
the generator: follow [references/custom-view.md](references/custom-view.md) instead of steps 1–3.

## Step 1: The resource

The generator needs the contract files of the resource, the `contract` and `schemas` files of
`shared/src/features/<name>/`. When they do not exist, the backend comes first: the `backend-feature` skill (or
`pnpm gen:resource <name>`). Ask only what the request does not answer: the name (the plural in
kebab-case, `--singular` when it is not the plural without `-s`), and whether the standard resource
(a `title` and a `body`) is what the user wants; the generator supports that one.

## Step 2: Generate

```bash
pnpm gen:screen <name> [--singular <one>]      # make gen-screen ARGS="<name>"
```

It refuses, before writing, a path, route name, text group or file that exists, a missing contract
or a missing anchor line (`// @gen-screen:routes`, `// @gen-screen:locales`). It prints what it
created and edited; read the view before changing anything. It is all or none: a failure half-way
puts the tree back.

Start over: `pnpm gen:screen --remove <name>`. It removes only files and registration blocks that
carry its marker and are what it wrote; it refuses a hand edit (`--force-edits` only when the user
agrees to lose it).

## Step 3: Shape the screen

- **Columns and fields**: the `COLUMNS` of the view and the form fields; the contract's schemas are
  `shared/features/<name>/schemas` (the body of a create or update that does not compile is the
  contract saying a field is not there).
- **Texts**: the group named like the resource in camel case in the three locales; translate the
  words in `«»` in `uk` and `pl`. A new key goes into all three (`pnpm check:i18n`).
- **Navigation**: the generator edits no menu. A menu item is `components/menu/menu-items.ts`, a
  dashboard card `components/dashboard/dashboard-cards.ts`; ask the user where the screen is reached
  from.
- **Rules a user sees**: a refusal of the server arrives as `details.issues` (shown under the field
  by `UiField`) or as a `reason` (`useApiForm`'s `errorText` words it); do not catch errors by hand.
- **Revision** (optimistic locking, `documentation/en/frontend/adding-a-screen.md`, "A record
  changed in another tab"): the edit form and the delete send the `revision` of the row as it was
  opened (`body.revision`, `query: { revision }`); a new form that changes the row does the same.
  The "changed, open it again" text (`errors.reason.stale_revision`) is bound to
  `error.reason === ErrorReason.record.staleRevision` in `errorText`, never to a 409 status; the
  input stays and the list reloads quietly. Do not refresh the revision of an open form silently:
  that would overwrite the other change.
- **Extra calls** (a filter, a status action): the same blocks, `usePagedList` input from a ref for a
  filter, `useApiForm(<contract>)` for an action; a call that needs no policy is `callApi` in place.

## Step 4: Verify

1. `make check` clean.
2. `pnpm --filter frontend test:e2e` (the generated mock spec runs with it). A fixed answer of
   the API in a mock spec is `mockContract` (`packages/frontend/e2e/mock/mock-contract.ts`), not a
   hand-written `page.route`; a server with state shared by two tabs (the generated revision test,
   `api.newTab()` of `packages/frontend/e2e/mock/support.ts`) is the exception.
3. The round trip through the backend and the database is the live suite
   (`pnpm --filter frontend test:e2e:live`); add a live spec only when the user wants one.
4. Check the golden path by hand: open the screen, create, edit, delete, reload.
