---
sidebar:
    group: packages
    order: 27
---

# Adding a screen

`pnpm gen:screen <name>` (or `make gen-screen ARGS=<name>`) writes the screen of a resource that [`pnpm gen:resource <name>`](/en/backend/gen-resource) made: a list of the rows of the signed-in user with a form to create and edit one and a confirmation to delete one. It is the pair of the backend generator, with the same names. Code: [scripts/gen-screen.mjs](https://github.com/Blazheiko/vibe-template/blob/main/scripts/gen-screen.mjs).

```bash
pnpm gen:resource products     # the table, the migration, the API, the contract
pnpm gen:screen products       # the screen over that contract
pnpm gen:screen --remove products   # takes the screen back out while it is not merged
```

The screen is at `/products` for a signed-in user. It supports the resource as `gen:resource` writes it (a `title` and a `body`); when you reshape the resource, edit the generated view by hand. The generator needs `pnpm gen:resource <name>` first and tells so when the contract files are missing.

## What it writes

| Part of the screen | File                                                                              |
| ------------------ | --------------------------------------------------------------------------------- |
| The view           | `packages/frontend/src/views/ProductsView.vue`                                    |
| The route          | a block in `src/router/index.ts` (`/products`, `requiresAuth`)                    |
| The texts          | a group `products` in `src/locales/en.ts`, `uk.ts` and `pl.ts` (one set of three) |
| The unit spec      | `src/views/__tests__/ProductsView.spec.ts`                                        |
| The mock e2e spec  | `e2e/mock/products.spec.ts`                                                       |

Five logical parts (the view, the route, the three locales as one, two specs); there is no composable of its own because the view uses the shared ones. The generated files and the two registration blocks carry a marker with the SHA-256 of what the generator wrote, so `--remove` knows a hand edit and refuses it (`--force-edits` takes it out anyway).

## How the view is built

The view holds no request code of its own; it assembles the building blocks of the data layer ([ADR 0010](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0010-frontend-data-layer.md)):

- the list: [`usePagedList(productContracts.list)`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/composables/usePagedList.ts) reads the first page, "Load more" the next one, a change of the data reads the first page again without hiding the table;
- the table: [`UiDataTable`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/components/ui/UiDataTable.vue) with the skeleton while it loads, the empty state and "Load more";
- the form: [`useApiForm(productContracts.create)`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/composables/useApiForm.ts) and the same for `update`: `busy`, the error of the form, the error of each field (`details.issues` of the server) shown under the field by `UiField`;
- the delete: `UiConfirmDialog`, then `useApiForm(productContracts.remove)`.

Every request goes through the contract from `shared/features/products/contract` (`callApi`), so a wrong body or a missing path parameter is a compile error.

## A record changed in another tab

The resource uses [optimistic locking](/en/backend/gen-resource#optimistic-locking): every row has a `revision`, and a change or a delete names the one it read. The form keeps the row as it opened it, so the save sends `revision` from that moment in its body and the delete sends it as `?revision=`. When the row changed since (another tab, another device), the server answers `409` with `reason: "stale_revision"` and changes nothing.

The view gives that reason, and only that reason, its own text: `errorText` of `useApiForm` returns `errors.reason.stale_revision` ("This record was changed after you opened it. Open it again to see the latest version.") when `error.reason` is [`ErrorReason.record.staleRevision`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/errors/reasons.ts), and `undefined` for any other error, so another `409` (another business conflict) shows the message of the server as before. The form or the confirmation stays open with the user's input, and the list is read again in the background; closing the form and opening the row again gives its latest revision.

## The texts

The words of the screen are in the group named like the resource in camel case (`products`). The English text is the resource's own words; the Ukrainian and Polish blocks are a frame whose nouns are the English words in `«»`: translate them (the `i18n:check` of `make check` fails a key a locale lacks, not an untranslated one). Buttons use the shared `common.save`, `common.cancel`, `common.edit`, `common.delete`.

## The tests

- The unit spec mocks `callApi` and checks the list and "Load more", the empty state, the create (and the trimmed title), the error of a field kept in the open form, the edit with its id, revision and fields, the delete with its revision only after the confirmation, the stale-revision text with the input kept (in the form and in the confirmation), and that another `409` keeps the message of the server.
- The mock e2e spec answers the API with [`mockContract`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/e2e/mock/mock-contract.ts) (the method and the path are the contract's, the answer is typed by it) and goes through the list, a create and a delete in the browser. Its second test opens two tabs (`api.newTab()` of [`support.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/e2e/mock/support.ts)) over one faked server that keeps the revision: the other tab saves first, this tab's save gets the stale-revision text and keeps its input, and after opening the row again its save goes through. Its third test checks the requests of a save with [`expectRequests`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/e2e/mock/network.ts): a create refused once (`mockContractError` with `times: 1`) shows the error of the form, keeps the input and reads the list no more; a double click on save then sends one create and reads the list once.
- A round trip through the backend and the database is the live suite (`pnpm --filter frontend test:e2e:live`); the generator writes no live spec, because a live test needs your data rules.

## After the generator

1. Translate the words in `«»` in the Ukrainian and Polish blocks.
2. Add a menu item or a dashboard card that leads to `/products` if the screen needs one (the generator edits no menu).
3. Run `make check` and `pnpm --filter frontend test:e2e`.

It works the same in a `base` and in a `full` project: the screen uses only components of the base.
