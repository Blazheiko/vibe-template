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
pnpm gen:resource --remove demo-items --force-edits   # … also when its files or table were edited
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

The singular drops `-ies` → `-y`, `-sses`/`-xes`/`-ches`/`-shes` and a consonant + `-uses` (`statuses`) → without `-es`, or the final `-s`; check the printed names and pass `--singular` when the rule misses. A word whose singular is the same (`data`) is refused, and so is a pair that gives the same identifier (`demo-1items --singular demo1items` → `Demo1items` for both the list and the row). The generator also refuses, before it writes anything, two derived names that are the same (identifiers, files, PostgreSQL names), a name whose index or constraint (`<table>_user_id_id_idx`, `<table>_user_id_users_id_fkey`, `<table>_pkey`, `<table>_id_seq`) is already in `schema.ts` or a migration, a name whose folder, table, id, contract, path or route prefix already exists, a name whose identifiers would clash with what the generated code imports or with the globals (`results` → `Result` of better-result, `errors` → `Error`), and one whose wire types `shared` already exports (`notification-items` → `NotificationItem`).

## What it writes

| File                                                                    | Layer                                                                                                                                                                                                               |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/backend/src/database/schema.ts` (table added)                 | table `title varchar(200)`, `body text`, `revision integer` (from 1), timestamps, owner with `ON DELETE CASCADE`                                                                                                    |
| `packages/backend/src/database/ids.ts` (two lines added)                | the row id brand                                                                                                                                                                                                    |
| `packages/backend/src/drizzle/migrations/<timestamp>_create_<table>/`   | the migration, written by `drizzle-kit generate` (no database needed)                                                                                                                                               |
| `app/features/<name>/<one>-repository.ts`                               | Drizzle queries, each scoped by the owner; update and delete by the revision too                                                                                                                                    |
| `app/features/<name>/<one>-transformer.ts` + `.spec.ts`                 | the wire form, every field named                                                                                                                                                                                    |
| `app/features/<name>/<one>-service.ts` + `.spec.ts`                     | `AppResult` for not found, a stale revision and an empty update                                                                                                                                                     |
| `app/features/<name>/<one>-controller.ts`                               | `(context, userId)` handlers, path id through `<One>Id.parse`                                                                                                                                                       |
| `app/features/<name>/routes.ts` + `.spec.ts`                            | an `authenticatedGroup` with the schemas next to each route; the spec runs the route validators on `revision`                                                                                                       |
| `app/features/<name>/index.ts`                                          | the public surface for other features                                                                                                                                                                               |
| `app/features/<name>/<one>-repository.pg.test.ts`                       | the repository and the service on PostgreSQL (`make test-pg`): owner, a race of two changes, a stale delete; its users come from `createFactories` ([Test data factories](/en/backend/testing#test-data-factories)) |
| `packages/backend/src/app/http/http-routes.ts` (two lines added)        | the registration of the group                                                                                                                                                                                       |
| `packages/shared/src/features/<name>/contract.ts`                       | the client descriptor of the five routes; the browser imports it, schemas as types only                                                                                                                             |
| `packages/shared/src/features/<name>/schemas.ts`                        | the create and update bodies and the response schemas (allow-list)                                                                                                                                                  |
| `documentation/backend/<name>.md`, `documentation/en/backend/<name>.md` | a documentation stub in both locales, in the Backend sidebar group                                                                                                                                                  |

The routes, all behind `session_web`, `csrf_guard` and `auth_guard`:

| Method   | Path                   | Answer                                                                                               |
| -------- | ---------------------- | ---------------------------------------------------------------------------------------------------- |
| `GET`    | `/api/<name>`          | a cursor page `{ status, items, nextCursor }`, newest first; `cursor`, `limit` 1–100 (20 by default) |
| `POST`   | `/api/<name>`          | `{ status, item }`                                                                                   |
| `GET`    | `/api/<name>/:<one>Id` | `{ status, item }`, `404` for another user's row                                                     |
| `PATCH`  | `/api/<name>/:<one>Id` | `{ status, item }`; the body names `revision`; no field → `400`, stale → `409`                       |
| `DELETE` | `/api/<name>/:<one>Id` | `{ status, id }`; `?revision=`, stale → `409`                                                        |

### Optimistic locking

Every row has a `revision`: `1` when it is created, one more with every change. A client sends back the revision it read: `PATCH` in its body, `DELETE` as `?revision=` (a `DELETE` has no body, see [`body-methods.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/body-methods.ts)). The generated `update()` writes with `WHERE id AND user_id AND revision` and moves the revision on in the same `UPDATE` (`revision + 1`, back to `1` at the int4 maximum `2147483647`, so the write never fails with `22003`; a client that read revision 1 some 2^31 writes before would match again, which optimistic locking accepts); `delete()` names the revision the same way. Of two changes from the same read, the first takes the row lock and moves the revision; the second waits for that lock, sees the new revision when PostgreSQL re-checks its `WHERE` (READ COMMITTED), and changes nothing.

`revision` is bounded by its `integer` (int4) column, from 1 to 2147483647, in the PATCH body and in `?revision=` alike: a larger number is a `422 validation_failed` from the route schema, never a PostgreSQL error (`22003`, a `500`); `routes.spec.ts` checks both validators.

A write that matched no row is told apart by an owner-scoped read (`missingOrStale` in the service): the row of the user exists, so its revision is stale — `409 conflict` with `reason: "stale_revision"` ([error catalogue](/en/backend/errors)); or there is no such row of the user — `404`, the same for a row of another user, so the answer tells nothing about it. The read runs after the write: a row deleted in between answers `404`, which is what it is then. The term is the one of `user_preferences.revision` ([user-preferences-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/user/user-preferences-repository.ts)). The frontend side is in [How to add a screen](/en/frontend/adding-a-screen#a-record-changed-in-another-tab).

The `shared` files need no index: they are imported as `shared/features/<name>/contract` and `shared/features/<name>/schemas` (the `./features/*/contract` and `./features/*/schemas` exports of [packages/shared/package.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/package.json)). `route-contracts.spec.ts` finds every `shared/src/features/*/contract.ts`, and `check-bundle-graph` fails when the frontend bundle holds a `schemas.ts` of a feature folder. So the generator edits three existing files: `schema.ts`, `ids.ts` and `http-routes.ts`. The features written before this layout keep `shared/src/contracts/`, `shared/src/schemas/` and `shared/src/responses/`.

Every file is Prettier-formatted and starts with the marker `// Generated by pnpm gen:resource <name> (sha256:<hash>).` (a page: `<!-- Generated by pnpm gen:resource <name> (sha256:<hash>) -->` after the frontmatter; the table: the same comment above it). The hash is the first 16 hex digits of the SHA-256 of what the generator wrote (the file, or the table block from its marker to its closing `)`), with the hash itself left out: `--remove` compares it to tell a hand edit. drizzle-kit writes the migration folder, so its marker is a SQL comment on the first line of `migration.sql`: `-- Generated by pnpm gen:resource <name> (sha256:<hash>; snapshot.json sha256:<hash>).`, the hash of `migration.sql` itself (that hash left out), then the hash of every other file drizzle-kit wrote in the folder. The migrator runs the comment with the first statement and the drift check reads only the snapshots, so the marker changes nothing for `make db-migrate` or `make check`. If a step fails (a registration point it cannot find, drizzle-kit), the generator puts the tree back as it was.

## The migration

The migration is written by `drizzle-kit generate` with a temporary config without database settings (as the migration drift check [check-migration-drift.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/scripts/check-migration-drift.ts) does, see [Testing](/en/backend/testing)), so it needs neither `.env` nor PostgreSQL. Two checks keep it the migration of this table alone:

- **Before anything is written**, the generator runs drizzle-kit on a temporary copy of the migrations against the current `schema.ts`. If that would write a migration, `schema.ts` has a change no migration holds, and drizzle-kit would put it into the migration of the feature: the generator refuses, prints the SQL of that change and changes nothing. Add its migration first (`make db-generate`) or undo it.
- **After**, drizzle-kit writes into a temporary copy again, and the new folder reaches `src/drizzle/migrations/` only when it is one `*_create_<table>` migration whose `migration.sql` holds `CREATE TABLE "<table>"`, its index `<table>_user_id_id_idx` and its foreign key `<table>_user_id_users_id_fkey` to `users`, and nothing else. Otherwise the whole feature is taken back.

Create has no rate limit and no cap on the rows of a user: add a `rateLimit` to the route and a count check to the service if the resource needs them.

## After generating

1. Shape the table in `database/schema.ts` and run `make db-generate ARGS="--name <change>"` for the change (before the feature is merged and before that migration, you may instead `--remove` and generate again: the table is changed by then, so `--remove --force-edits`).
2. Change the request schemas, the response schema and the transformer together; the transformer spec shows that a column reaches the answer only when the transformer names it.
3. Put the rules of the resource into the service and its spec.
4. `make db-migrate`, `make dev`, call the routes; `make check`; `make test-pg` runs the repository test.
5. Replace the documentation stub with a description of the resource, in both locales.

The tutorial [How to add a feature](/en/backend/adding-a-feature) opens with `pnpm gen:resource notes` and explains each generated file, its code trimmed to list and create, and what to change in it.

## Removing a generated feature

`pnpm gen:resource --remove <name>` deletes the two feature folders (`app/features/<name>/`, `shared/src/features/<name>/`), the documentation pages and the `*_create_<table>` migration, and takes the lines it added out of `schema.ts`, `ids.ts` and `http-routes.ts`; `shared/src/features/` goes too when it is left empty. `make check` is green afterwards, as before the feature was generated.

It is meant for a feature that is not merged yet, and it is all or nothing. First it plans every deletion and every edit and checks them; it refuses, listing every reason and changing nothing, when any of these fails:

- **Written by the generator:** every file it would delete carries the marker for this name, the folders hold no file added by hand, and the table block in `schema.ts` has the marker. A hand-written feature (`--remove notifications`) is never touched, whatever `--singular` says.
- **Unchanged since:** the content of each file, of the table block and of each file of the migration folder (`migration.sql`, `snapshot.json`) still has the hash of its marker. A file, table or migration you edited (a column, a rule in the service, the stub page filled in, another `title` length in `migration.sql`) is refused, naming the file, so your work is not lost; `--force-edits` removes them anyway, when you mean to throw the edits away. A file without a hash (from an older generator) counts as edited, and so does a migration folder without its marker or missing a file its marker lists. A file added by hand to the migration folder is refused even with `--force-edits`.
- **Registrations as generated:** in `ids.ts`, `schema.ts` and `http-routes.ts` the lines it added are found as generated, each once, and once they are out none of the names of the feature is left. A registration line changed by hand (`demoItemRoutes, // mine`) is refused even with `--force-edits`: put it back as generated, or remove the feature by hand.
- **The newest migration:** `migration.sql` still holds only the table, index and foreign key, and no later migration builds on it: drizzle-kit 1.0 chains the migrations through `snapshot.json`, whose `prevIds` name the `id` of the snapshot before, so a migration is removed only when no other migration comes after it. With two generated features, remove the newer one first (and generate it again afterwards, if you want it). A migration you generated for a change of the table (`make db-generate`) comes after it too: remove that folder by hand first, or keep the feature.
- **Nothing else uses it:** no file in `packages/*/src` outside the generated set imports `features/<name>/` (a backend feature, a frontend page through `shared/features/<name>/contract`) or takes the table constant or row id from the schema or the ids (`relations.ts`), and no documentation page links to its page. Remove those uses first; `--force-edits` does not skip this.
- **Not merged:** no target is on `origin/dev`, `origin/main`, `dev` or `main`: a merged migration may be applied somewhere and is never edited or deleted. `--force` skips only this check, for a local experiment.

A feature that cannot be removed this way (it is merged, or a later migration builds on its table) stays, and its table goes with a new migration that drops it: delete the code and the registrations by hand, `make db-generate ARGS="--name drop_<table>"`, and check the `DROP TABLE` it writes.

Then it applies the plan: the edited files first, then the deletions. If a step fails half-way (a file system error), every step already taken is undone: the edited files get their text back, the deleted files and folders are written again. This holds for errors, not for a killed process (Ctrl+C, a crash, a power loss): then check `git status` and `git diff`, put the tree back with `git checkout` / `git clean` on the feature's paths, or run the command again. The plan, the undo and the drift check are shared with the module operations: [`scripts/change-plan.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/change-plan.mjs) ([Module manifests](/en/backend/modules)).

The merged check reads your local refs: run `git fetch` first. Without `origin/dev`/`origin/main`, or with a fetch older than a day, the command prints a warning. A local database that applied the migration keeps the table: drop it yourself.

## Tests

`scripts/gen-resource.test.mjs` (part of `make check`, through `pnpm test:scripts`) generates into a temporary copy of the files the generator edits: the names and the refused names (a name in a comment, like `NoteId` in `ids.ts`, takes nothing), the files, markers and registrations, that no `shared` index changes, that the contract imports nothing but the contract helper at run time, that `--remove` restores every edited file to the byte, that it never touches a hand-written feature (`notifications`, `mfa --singular mf`, `websocket --singular ws`), a file added by hand, a file, table or migration edited by hand, `migration.sql` or `snapshot.json` (until `--force-edits`), a registration line changed by hand (the tree stays byte-identical), a feature still imported or linked from outside it, a feature committed on `dev`, or a migration a later one builds on (two features: the older refuses; newer then older both go), that a fault at any step of a removal is undone, that a name pair like `demo-1items --singular demo1items` is refused, and the rollback of a failed run. A stand-in for drizzle-kit writes chained folder-per-migration snapshots: the drift check refuses a schema change without a migration, and a migration that carries another table is taken back. A test checks that the generated `UPDATE` and `DELETE` name the revision next to the id and the owner, that the contracts carry it and that the service tells `409` from `404`. Two mutants of [`scripts/mutants/catalogue.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/mutants/catalogue.mjs) (`revision-generated-update`, `revision-generated-delete`) drop the condition from the template; `pnpm mutants` generates a resource from it and runs the generated PG test, which must fail ([docs/quality/mutants.md](https://github.com/Blazheiko/vibe-template/blob/main/docs/quality/mutants.md)). The real drizzle-kit and the generated code are checked by an acceptance run: `pnpm gen:resource demo-items && make check`, then `pnpm gen:resource --remove demo-items && make check`, both green.
