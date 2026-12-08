---
sidebar:
    group: tutorials
    order: 20
---

# Resource generator

`pnpm gen:resource <name>` (or `make gen-resource ARGS=<name>`) writes a complete backend feature in the [feature form](/en/backend/architecture): the rows of the signed-in user with list, get, create, update and delete. The result passes `make check` as it is; then you shape it to the resource you need. Code: [scripts/gen-resource.mjs](https://github.com/Blazheiko/vibe-template/blob/main/scripts/gen-resource.mjs).

```bash
pnpm gen:resource demo-items
pnpm gen:resource news --singular news-item   # when the singular is not "the plural without -s"
pnpm gen:resource --remove demo-items         # takes a feature that is not merged yet back out
```

## The name

`<name>` is the plural in kebab-case (`demo-items`), up to 40 characters. Every other name comes from it:

| What                 | `demo-items`                                                                     |
| -------------------- | -------------------------------------------------------------------------------- |
| Folders, URL prefix  | `app/features/demo-items/`, `shared/src/features/demo-items/`, `/api/demo-items` |
| Table, Drizzle const | `demo_items`, `demoItems`                                                        |
| Row id (ADR 0007)    | `DemoItemId` in `database/ids.ts`, path parameter `:demoItemId`                  |
| Layer files          | `demo-item-repository.ts`, `demo-item-service.ts`, …                             |
| Exports              | `demoItemContracts`, `demoItemRoutes`, `demoItemService`, …                      |
| Migration            | `<timestamp>_create_demo_items`                                                  |

The singular drops `-ies` → `-y`, `-sses`/`-xes`/`-ches`/`-shes` and a consonant + `-uses` (`statuses`) → without `-es`, or the final `-s`; check the printed names and pass `--singular` when the rule misses. A word whose singular is the same (`data`) is refused. The generator also refuses, before it writes anything, a name whose folder, table, id, contract, path or route prefix already exists, a name whose identifiers would clash with what the generated code imports or with the globals (`results` → `Result` of better-result, `errors` → `Error`), and one whose wire types `shared` already exports (`notification-items` → `NotificationItem`).

## What it writes

| File                                                                    | Layer                                                                                   |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `packages/backend/src/database/schema.ts` (table added)                 | table `title varchar(200)`, `body text`, timestamps, owner with `ON DELETE CASCADE`     |
| `packages/backend/src/database/ids.ts` (two lines added)                | the row id brand                                                                        |
| `packages/backend/src/drizzle/migrations/<timestamp>_create_<table>/`   | the migration, written by `drizzle-kit generate` (no database needed)                   |
| `app/features/<name>/<one>-repository.ts`                               | Drizzle queries, each scoped by the owner                                               |
| `app/features/<name>/<one>-transformer.ts` + `.spec.ts`                 | the wire form, every field named                                                        |
| `app/features/<name>/<one>-service.ts` + `.spec.ts`                     | `AppResult` for not found and an empty update                                           |
| `app/features/<name>/<one>-controller.ts`                               | `(context, userId)` handlers, path id through `<One>Id.parse`                           |
| `app/features/<name>/routes.ts`                                         | an `authenticatedGroup` with the schemas next to each route                             |
| `app/features/<name>/index.ts`                                          | the public surface for other features                                                   |
| `app/features/<name>/<one>-repository.pg.test.ts`                       | the repository on PostgreSQL (`make test-pg`)                                           |
| `packages/backend/src/app/routes/http-routes.ts` (two lines added)      | the registration of the group                                                           |
| `packages/shared/src/features/<name>/contract.ts`                       | the client descriptor of the five routes; the browser imports it, schemas as types only |
| `packages/shared/src/features/<name>/schemas.ts`                        | the create and update bodies and the response schemas (allow-list)                      |
| `documentation/backend/<name>.md`, `documentation/en/backend/<name>.md` | a documentation stub in both locales, in the Backend sidebar group                      |

The routes, all behind `session_web`, `csrf_guard` and `auth_guard`:

| Method   | Path                   | Answer                                           |
| -------- | ---------------------- | ------------------------------------------------ |
| `GET`    | `/api/<name>`          | `{ status, items }`, newest 100 first            |
| `POST`   | `/api/<name>`          | `{ status, item }`                               |
| `GET`    | `/api/<name>/:<one>Id` | `{ status, item }`, `404` for another user's row |
| `PATCH`  | `/api/<name>/:<one>Id` | `{ status, item }`; no field → `400`             |
| `DELETE` | `/api/<name>/:<one>Id` | `{ status, id }`                                 |

The `shared` files need no index: they are imported as `shared/features/<name>/contract` and `shared/features/<name>/schemas` (the `./features/*/contract` and `./features/*/schemas` exports of [packages/shared/package.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/package.json)). `route-contracts.spec.ts` finds every `shared/src/features/*/contract.ts`, and `check-bundle-graph` fails when the frontend bundle holds a `schemas.ts` of a feature folder. So the generator edits three existing files: `schema.ts`, `ids.ts` and `http-routes.ts`. The features written before this layout keep `shared/src/contracts/`, `shared/src/schemas/` and `shared/src/responses/`.

Every file is Prettier-formatted and starts with the marker `// Generated by pnpm gen:resource <name>.` (a page: `<!-- Generated by pnpm gen:resource <name> -->` after the frontmatter; the table: the same comment above it). If a step fails (a registration point it cannot find, drizzle-kit), the generator puts the tree back as it was.

Create has no rate limit and no cap on the rows of a user: add a `rateLimit` to the route and a count check to the service if the resource needs them.

## After generating

1. Shape the table in `database/schema.ts` and run `make db-generate ARGS="--name <change>"` for the change (before the feature is merged you may also `--remove` and generate again).
2. Change the request schemas, the response schema and the transformer together; the transformer spec shows that a column reaches the answer only when the transformer names it.
3. Put the rules of the resource into the service and its spec.
4. `make db-migrate`, `make dev`, call the routes; `make check`; `make test-pg` runs the repository test.
5. Replace the documentation stub with a description of the resource, in both locales.

The tutorial [How to add a feature](/en/backend/adding-a-feature) opens with `pnpm gen:resource notes` and explains each generated file, its code trimmed to list and create, and what to change in it.

## Removing a generated feature

`pnpm gen:resource --remove <name>` deletes the two feature folders (`app/features/<name>/`, `shared/src/features/<name>/`), the documentation pages and the `*_create_<table>` migration, and takes the lines it added out of `schema.ts`, `ids.ts` and `http-routes.ts`; `shared/src/features/` goes too when it is left empty. `make check` is green afterwards, as before the feature was generated. Lines you changed by hand in those files are reported, not guessed at.

It is meant for a feature that is not merged yet, and it changes nothing when any of these fails:

- every file it would delete carries the marker for this name, the folders hold no file added by hand, and the table block in `schema.ts` has the marker: a hand-written feature (`--remove notifications`) is never touched, whatever `--singular` says;
- no target is on `origin/dev`, `origin/main`, `dev` or `main`: a merged migration may be applied somewhere and is never edited or deleted. Such a feature is removed by hand with a new migration that drops the table. `--force` skips only this check, for a local experiment.

The second check reads your local refs: run `git fetch` first. Without `origin/dev`/`origin/main`, or with a fetch older than a day, the command prints a warning. A local database that applied the migration keeps the table: drop it yourself.

## Tests

`scripts/gen-resource.test.mjs` (part of `make check`, through `pnpm test:scripts`) generates into a temporary copy of the files the generator edits: the names and the refused names (a name in a comment, like `NoteId` in `ids.ts`, takes nothing), the files, markers and registrations, that no `shared` index changes, that the contract imports nothing but the contract helper at run time, that `--remove` restores every edited file to the byte, that it never touches a hand-written feature (`notifications`, `mfa --singular mf`, `websocket --singular ws`), a file added or changed by hand, or a feature committed on `dev`, and the rollback of a failed run. The migration and the generated code are checked by an acceptance run: `pnpm gen:resource demo-items && make check`, then `pnpm gen:resource --remove demo-items && make check`, both green.
