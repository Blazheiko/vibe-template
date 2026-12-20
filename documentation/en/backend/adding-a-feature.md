---
sidebar:
    - group: first-day
      order: 70
      label: '7. How to add a feature'
    - group: tutorials
      order: 10
      label: '7. How to add a feature'
---

# How to add a feature to the backend

This tutorial adds a new **`notes`** resource (the current user's notes) with two endpoints, `GET /api/notes` and `POST /api/notes`, and walks through every layer of the project architecture: shared schemas → Drizzle table and migration → repository → transformer → service → controller → contract and routes → Vitest unit test. A feature lives in two folders: the backend part in `app/features/notes/` (repository, transformer, service, controller, routes and tests side by side; [`layering.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/architecture/layering.spec.ts) checks the order of the layers inside it), and its contract and schemas in `shared/src/features/notes/`.

::: tip Fast path: the generator

```bash
pnpm gen:resource notes        # or: make gen-resource ARGS=notes
```

One command writes the whole chain for `notes`, and `make check` passes on it as it is:

- the table in `database/schema.ts`, the row id `NoteId` in `database/ids.ts` and the migration `<timestamp>_create_notes/` (by `drizzle-kit generate`, no database needed);
- `app/features/notes/`: repository, transformer, service, controller, `routes.ts`, `index.ts`, the specs of the transformer, the service and the routes (the bounds of `revision`), and a repository test on PostgreSQL;
- `shared/src/features/notes/`: `contract.ts` (the client descriptor) and `schemas.ts` (the request and response schemas);
- the registration in `http-routes.ts` and a documentation stub in both locales.

It writes five routes: list, get, create, update and delete. The steps below show its code trimmed to list and create, explain each file, and say after each one what you usually change. Names, `--singular`, `--remove` and what the generator refuses: [Resource generator](/en/backend/gen-resource). To write the feature by hand instead, follow the same steps and create the files yourself.
:::

::: info Before you read
Work through the [First route](/en/guide/first-endpoint) exercise: it shows the same layers (schema → service → controller → route) without a database. This tutorial adds a table, a migration, a repository, a transformer and session protection for the route.
:::

::: tip A skill for the agent
Claude Code can walk these steps itself: the repository has the skill [`backend-feature`](https://github.com/Blazheiko/vibe-template/blob/main/.claude/skills/backend-feature/SKILL.md) (`.claude/skills/backend-feature/`). It runs the generator and then shapes the result. This page is the source of truth: if the skill and the tutorial disagree, the tutorial is right. Agents without skill support read this page directly.
:::

The overall picture of the layers is described in [Architecture](/en/backend/architecture), routing and middleware in [Routing](/en/backend/routing) and [Middleware](/en/backend/middlewares), working with the DB in [Database](/en/backend/database), and the path of a request in [Request lifecycle](/en/backend/request-lifecycle).

::: tip Verified in practice
The code below is the output of `pnpm gen:resource notes` without the get, update and delete routes. Written by hand into a clean copy of the repository, it passed `pnpm typecheck`, `pnpm --filter backend test` (including `note-service.spec.ts`, the `layering.spec.ts` layer check and the `route-contracts.spec.ts` route check), `npx eslint` for the changed files and the frontend bundle graph check, and the requests from step 10 were run against a live server.
:::

## What will be created

| Step | File                                                                | Action    | After `gen:resource`                |
| ---- | ------------------------------------------------------------------- | --------- | ----------------------------------- |
| 1, 2 | `packages/shared/src/features/notes/schemas.ts`                     | new       | you edit: fields and bounds         |
| 3    | `packages/backend/src/database/schema.ts`                           | edit      | you edit: the columns               |
| 3    | `packages/backend/src/database/ids.ts`                              | edit      | as generated                        |
| 3    | `packages/backend/src/drizzle/migrations/<timestamp>_create_notes/` | generated | a new one for each change           |
| 4    | `packages/backend/src/app/features/notes/note-repository.ts`        | new       | as generated, + your queries        |
| 5    | `packages/backend/src/app/features/notes/note-transformer.ts`       | new       | you edit: the fields                |
| 6    | `packages/backend/src/app/features/notes/note-service.ts`           | new       | you edit: the rules                 |
| 7    | `packages/backend/src/app/features/notes/note-controller.ts`        | new       | as generated                        |
| 8    | `packages/shared/src/features/notes/contract.ts`                    | new       | as generated                        |
| 8    | `packages/backend/src/app/features/notes/routes.ts`                 | new       | as generated, + limits, permissions |
| 8    | `packages/backend/src/app/http/http-routes.ts`                      | edit      | as generated                        |
| 9    | `packages/backend/src/app/features/notes/note-service.spec.ts`      | new       | you edit: tests of the rules        |

12 files: 8 new, 3 edits and the generated migration. `pnpm gen:resource notes` writes all twelve (the last column says which of them you then change by hand), and next to them `note-transformer.spec.ts`, `note-repository.pg.test.ts`, `index.ts` (what other features may import) and the documentation stub `documentation/backend/notes.md` with its `en/` twin.

**By hand after the generator** you change the resource, not the wiring: the columns (step 3, then a migration for the change), the schemas (steps 1–2), the transformer and its spec (step 5), the rules of the service and its spec (steps 6, 9) and the documentation stub. The repository queries, the controller, the contract, `routes.ts` and the registration stay as generated unless you add or remove a route.

Nothing else is edited: no index in `shared` (a feature folder of `shared/src/features/` is imported by its path, `shared/features/notes/contract` and `shared/features/notes/schemas`, through the `./features/*/contract` and `./features/*/schemas` exports of [packages/shared/package.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/package.json)), no barrel of repositories or transformers (they are files of the feature) and no schema registry (the schemas of a route are named next to it in `routes.ts`). The frontend call (end of step 8) is UI code and is not counted: the generator writes no frontend code either. The features written before this layout (`notifications`, `push-subscriptions`, …) keep their contracts in `shared/src/contracts/` and their schemas in `shared/src/schemas/` and `shared/src/responses/`; a new feature uses `shared/src/features/<name>/`.

## Step 1. Input schema in `shared`

The schemas of a feature live in one file, `packages/shared/src/features/<name>/schemas.ts`: the input schemas (this step) and the response schemas (the next one). Input payloads are described with ArkType schemas; the `"+": "reject"` key forbids extra fields.

```ts
// packages/shared/src/features/notes/schemas.ts
import { type } from '@arktype/type'

import { EntityIdSchema } from '../../brands/ids.js'
import { IsoDateTimeSchema } from '../../brands/wire.js'
import { cursorPageSchema } from '../../responses/cursor-page.js'
import {
    CanonicalErrorResponseSchema,
    type WithCanonicalError,
} from '../../responses/error-response.js'
import { cursorPageQueryFields } from '../../schemas/query/common.js'
import type { QueryInputOf } from '../../schemas/query/types.js'

// The request and response schemas of the feature: the server validates with them (routes.ts),
// the browser imports only their types (contract.ts).

// The bounds are the columns of `notes`: title varchar(200), body text (bounded here).
export const CreateNoteInputSchema = type({
    title: '1 <= string <= 200',
    'body?': 'string <= 5000',
    '+': 'reject',
})
export type CreateNoteInput = typeof CreateNoteInputSchema.infer
```

The backend imports it as `shared/features/notes/schemas`; nothing is added to an index. The generator also writes `UpdateNoteInputSchema` for `PATCH`: `revision` required (the one the client read, see [Optimistic locking](/en/backend/gen-resource#optimistic-locking)), every other field optional, `body: null` clears the body.

**After `gen:resource`:** change the fields and their bounds together with the columns of step 3; keep `'+': 'reject'`.

## Step 2. Response schemas in `shared`

Responses are built as `type.or(<success>, CanonicalErrorResponseSchema)`, see [error-response.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/responses/error-response.ts). `NoteSchema` lists every field the client gets (an allow-list); `Note` is the type the transformer returns. The server checks every response of the route against its schema in any environment: a mismatch gives a `500`, and an extra field is a `500` outside production and is stripped in production (the `log` mode) — see [Response validation](/en/backend/response-validation). Add to the same file:

```ts
/** One note as the client gets it: every field is listed (an allow-list). */
export const NoteSchema = type({
    id: EntityIdSchema,
    /** Starts at 1 and grows with every change; PATCH and DELETE send it back. */
    revision: '1 <= number.integer <= 2147483647',
    title: 'string',
    body: 'string | null',
    createdAt: IsoDateTimeSchema,
    updatedAt: IsoDateTimeSchema,
})
export type Note = typeof NoteSchema.infer

/** The page of the list when the query names no `limit`, and the largest one. */
export const NOTE_PAGE_DEFAULT = 20
export const NOTE_PAGE_MAX = 100

// GET: a cursor page; `cursor` is the `nextCursor` of the previous page.
export const ListNotesQuerySchema = type({
    ...cursorPageQueryFields({ defaultLimit: NOTE_PAGE_DEFAULT, maxLimit: NOTE_PAGE_MAX }),
    '+': 'reject',
})
export type ListNotesQuery = typeof ListNotesQuerySchema.infer
export type ListNotesQueryInput = QueryInputOf<typeof ListNotesQuerySchema>

/** A cursor page of the notes of the user, newest first. */
export const GetNotesResponseSchema = cursorPageSchema(NoteSchema)
export type GetNotesResponse = WithCanonicalError<typeof GetNotesResponseSchema.infer>

/** One note: the answer of GET, POST and PATCH. */
export const NoteResponseSchema = type.or(
    { status: "'success'", item: NoteSchema },
    CanonicalErrorResponseSchema,
)
export type NoteResponse = WithCanonicalError<typeof NoteResponseSchema.infer>
```

The generator also writes `DeleteNoteResponseSchema` (`{ status, id }`) and `RemoveNoteQuerySchema` (`?revision=` of `DELETE`). `revision` is in every row the client gets: it sends it back with a change or a delete. Ids are `EntityIdSchema` (a string on the wire), dates `IsoDateTimeSchema`.

The list is a cursor page ([Pagination](/en/backend/repositories#pagination)): `ListNotesQuerySchema` takes `cursor` (the `nextCursor` of the previous page) and `limit`, and `cursorPageSchema(NoteSchema)` answers `{ status, items, nextCursor }`; a list that needs more fields passes them as the second argument (`cursorPageSchema(NoteSchema, { total: 'number' })`).

No manual rebuild of the package is needed. The dev server (`pnpm dev`) and Vitest read `src/` through the `shared-source` condition (see `exports` in [packages/shared/package.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/package.json)), and `pnpm typecheck` and `pnpm lint` build `dist/`, which they read the types from, incrementally themselves (`tsc --build`).

**After `gen:resource`:** a new column reaches the client only when it is added here, to the transformer (step 5) and to its spec.

## Step 3. Table and migration

Add the table to the end of [packages/backend/src/database/schema.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/schema.ts). All the helpers you need (`pgTable`, `bigserial`, `bigint`, `varchar`, `text`, `timestamp`, `index`) are already imported there, and `users` is declared higher up in the file.

The id of a row is a branded type ([ADR 0007](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0007-branded-types.md)): declare it once in [database/ids.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/ids.ts), after the other `defineRowId` lines, as `export const NoteId = defineRowId('NoteId')` and `export type NoteId = RowIdOf<typeof NoteId>`, and add `NoteId` to the `import type { … } from './ids.js'` of `schema.ts`. The value holds the constructors: `NoteId.parse(raw)` for an id from a path or a query (`null` when the text is not an id), `NoteId.of(raw)` for an id the app wrote itself; [app/shared/domain/ids.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/domain/ids.ts) re-exports them, and `toEntityId` takes the brand of any row id. `.$type<…>()` changes only the TypeScript type: the migration is the same. Then a note id and a user id cannot be swapped, and outside text becomes a `NoteId` only through `NoteId.parse`; a cast (`as NoteId`) outside `app/shared/domain` and `database/ids.ts` is an ESLint error (`local/no-brand-cast`), and so is a cast to a container of the brand (`as NoteId[]`, `as Promise<NoteId>`, `as Record<string, NoteId>`) or to a type parameter constrained to it (feat-271).

```ts
export const notes = pgTable(
    'notes',
    {
        id: bigserial('id', { mode: 'bigint' }).$type<NoteId>().primaryKey(),
        userId: bigint('user_id', { mode: 'bigint' })
            .$type<UserId>()
            .notNull()
            .references(() => users.id, { onDelete: 'cascade' }),
        title: varchar('title', { length: 200 }).notNull(),
        body: text('body'),
        // Optimistic locking: every update adds one, and a write names the revision it read.
        revision: integer('revision').notNull().default(1),
        createdAt: timestamp('created_at').notNull().defaultNow(),
        updatedAt: timestamp('updated_at')
            .notNull()
            .defaultNow()
            .$onUpdate(() => new Date()),
    },
    (table) => [index('notes_user_id_id_idx').on(table.userId, table.id.desc())],
)
```

The index serves the list query: the rows of one user, newest id first. `$onUpdate` sets `updated_at` on every Drizzle update; `revision` starts at 1 and the repository adds one with every update.

::: warning Time zone
A `timestamp` column without a time zone: Drizzle writes and reads a JS `Date` as UTC, while `now()` is evaluated in the PostgreSQL session's time zone. That is why all application connections and `db:seed` are opened with `TimeZone=UTC` ([`pool-options.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/pool-options.ts)), and `created_at` does not shift even if the PostgreSQL server is configured with a different zone. A direct SQL client (psql etc.) sees values in UTC only if it sets `SET TimeZone = 'UTC'` itself.
:::

Generate the migration ([drizzle.config.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/drizzle.config.ts) writes them to `src/drizzle/migrations` in the "folder per migration" format):

```bash
pnpm --filter backend db:generate --name create_notes    # or: make db-generate ARGS="--name create_notes"
```

`drizzle-kit generate` compares the schema with the previous snapshots and **does not need a running DB**. It loads `schema.ts`, which imports `shared/dist`: in a fresh clone where `shared` was never built (`make setup` builds it), the command stops with `Package subpath './brand' is not defined by "exports"`; run `pnpm --filter shared build` once and repeat. The result is `src/drizzle/migrations/<timestamp>_create_notes/migration.sql`:

```sql
CREATE TABLE "notes" (
	"id" bigserial PRIMARY KEY,
	"user_id" bigint NOT NULL,
	"title" varchar(200) NOT NULL,
	"body" text,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "notes_user_id_id_idx" ON "notes" ("user_id","id" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;
```

To apply the migration to a live DB, run `pnpm --filter backend db:migrate` (you need PostgreSQL configured with the `PGSQL_*` settings). In this example the relation goes only through `userId`, so we leave [relations.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/relations.ts) unchanged.

**After `gen:resource`:** the generator has written this table, the id and the migration. Change the columns in `schema.ts` and generate a migration for the change (`make db-generate ARGS="--name <change>"`); before the feature is merged you may instead `pnpm gen:resource --remove notes`, generate again and edit the table before anything is migrated. An applied migration is never edited.

## Step 4. Repository

The repository is the only place where Drizzle queries are run. Every query names the owner: its methods take branded ids, the owner first: `findForUser(userId, id)`, `update(userId, id, data)` (ADR 0007, Р11). Row types come from `InferSelectModel` / `InferInsertModel`; an `I...Repository` interface and an implementation object. A file whose name ends in `-repository.ts` is the repository layer of the feature; the layer rules apply to it by its name.

```ts
// packages/backend/src/app/features/notes/note-repository.ts
import { and, desc, eq, sql } from 'drizzle-orm'
import type { InferInsertModel, InferSelectModel } from 'drizzle-orm'

import { db } from '#database/db.js'
import { notes } from '#database/schema.js'
import type { DbExecutor } from '#database/transaction.js'
import type { NoteId, UserId } from '#app/shared/domain/ids.js'
import { keysetAfter } from '#app/shared/db/keyset-sql.js'

export type NoteRow = InferSelectModel<typeof notes>
export type NoteInsert = InferInsertModel<typeof notes>

// Every query names the owner: a row of another user is never read, changed or deleted.
export interface INoteRepository {
    create(data: NoteInsert, executor?: DbExecutor): Promise<NoteRow>
    /**
     * Rows of the user newest first, after the id `after` when given: `limit + 1` of them, so
     * the caller cuts the page and knows whether more follow.
     */
    listForUser(userId: UserId, page: { after: NoteId | null; limit: number }): Promise<NoteRow[]>
}

export const noteRepository: INoteRepository = {
    async create(data, executor = db) {
        const [created] = await executor.insert(notes).values(data).returning()
        if (created === undefined) throw new Error('Note was not inserted')
        return created
    },

    async listForUser(userId, page) {
        const owner = eq(notes.userId, userId)
        return await db
            .select()
            .from(notes)
            .where(
                page.after === null
                    ? owner
                    : and(owner, keysetAfter([notes.id], [sql`${page.after}::bigint`])),
            )
            .orderBy(desc(notes.id))
            .limit(page.limit + 1)
    },
}
```

`executor = db` lets a service run the write inside a transaction (`withTransactionResult`). The generator also writes `findForUser`, `update` and `delete`, each scoped by `userId`; `update(userId, id, revision, data)` and `delete(userId, id, revision)` also name the revision the client read and match nothing when it moved on, and `update` moves the revision on in the same `UPDATE` (`revision + 1`, back to `1` at the int4 maximum) ([Optimistic locking](/en/backend/gen-resource#optimistic-locking)), and `note-repository.pg.test.ts`, which runs them on PostgreSQL (`make test-pg`); it creates the owner of the notes with the `createFactories` factory ([Test data factories](/en/backend/testing#test-data-factories)), not a manual insert into `users`.

The service and the transformer of the feature import it by a relative path (`./note-repository.js`). Nothing outside the feature does: another feature reaches `notes` only through its `index.ts`, and `index.ts` exports no repository ([`layering.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/architecture/layering.spec.ts)).

**After `gen:resource`:** add the queries the resource needs (a filter, a count for a per-user cap); keep `userId` in every one.

## Step 5. Transformer

The transformer turns a DB row into a public DTO: an id → `EntityId` with `toEntityId` (a string on the wire), `Date` → `IsoDateTime` with `toIsoDateTime` from `shared/brand`. Internal fields (`userId`) are not exposed: the transformer lists the fields of the answer explicitly, so a new column does not reach the API until it is added here.

```ts
// packages/backend/src/app/features/notes/note-transformer.ts
import { toIsoDateTime } from 'shared/brand'
import type { Note } from 'shared/features/notes/schemas'

import { toEntityId } from '#app/shared/domain/ids.js'
import type { NoteRow } from './note-repository.js'

// The wire form of a row. Every field the client gets is named here: a new column of the table
// stays on the server until it is added below (and to NoteSchema in shared).
export const noteTransformer = {
    serialize(row: NoteRow): Note {
        return {
            id: toEntityId(row.id),
            revision: row.revision,
            title: row.title,
            body: row.body,
            createdAt: toIsoDateTime(row.createdAt),
            updatedAt: toIsoDateTime(row.updatedAt),
        }
    },

    serializeArray(rows: readonly NoteRow[]): Note[] {
        return rows.map((row) => noteTransformer.serialize(row))
    },
}
```

The transformer imports only the row type of the repository (`import type`): at run time it imports no repository and no service. The generator also writes `note-transformer.spec.ts`: it shows that the owner and a new column stay on the server.

**After `gen:resource`:** name each new field here and in the spec.

## Step 6. Service

The service holds the business logic. It returns expected outcomes (not found, conflict, limit) as `AppResult<T>` (a `Result` from `better-result`, see [errors.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/errors/errors.ts)). Repository calls are not wrapped: a DB failure is thrown, and the transport responds with 500, a log entry and a Sentry event ([ADR 0004](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0004-result-for-expected-outcomes.md)).

```ts
// packages/backend/src/app/features/notes/note-service.ts
import { Result } from 'better-result'
import type { CursorPage } from 'shared/responses'
import type { CreateNoteInput, Note } from 'shared/features/notes/schemas'

import { decodeCursor, encodeCursor, onePart, takePage } from '#vendor/utils/db/keyset.js'
import { NoteId, type UserId } from '#app/shared/domain/ids.js'
import { asCursor } from '#app/shared/domain/wire.js'
import { badRequest, type AppResult } from '#app/shared/errors/errors.js'
import { noteRepository } from './note-repository.js'
import { noteTransformer } from './note-transformer.js'

/** The cursor format of the list: its tag, then the id of the last row of the page. */
const NOTE_CURSOR_FORMAT = 'notes.v1'

// The notes of the signed-in user. Expected outcomes are results; a database failure
// throws and the route answers 500 (ADR 0004).
export const noteService = {
    /**
     * A cursor page of the user's rows, newest first. A cursor this list did not make is a 400
     * with reason `invalid_cursor`.
     */
    async list(
        userId: UserId,
        page: { cursor?: string | undefined; limit: number },
    ): Promise<AppResult<CursorPage<Note>>> {
        let after: NoteId | null = null
        if (page.cursor !== undefined) {
            after = decodeCursor(page.cursor, NOTE_CURSOR_FORMAT, onePart(NoteId.parse))
            if (after === null) return Result.err(badRequest('Invalid cursor', 'invalid_cursor'))
        }
        const rows = await noteRepository.listForUser(userId, { after, limit: page.limit })
        const cut = takePage(rows, page.limit, (row) => row.id)
        return Result.ok({
            items: noteTransformer.serializeArray(cut.items),
            nextCursor:
                cut.next === null
                    ? null
                    : asCursor(encodeCursor(NOTE_CURSOR_FORMAT, [String(cut.next)])),
        })
    },

    async create(userId: UserId, input: CreateNoteInput): Promise<AppResult<{ item: Note }>> {
        const row = await noteRepository.create({
            userId,
            title: input.title,
            body: input.body ?? null,
        })
        return Result.ok({ item: noteTransformer.serialize(row) })
    },
}
```

The generated `get`, `update` and `remove` answer `Result.err(noteNotFound())` (404) for a row of another user, and `update` answers `400` for a body that names no field. When `update` or `remove` match no row, the service reads the row of the user: it is there, so the revision is stale (`409` with `reason: "stale_revision"`, `noteStale()`), or it is not (`404`).

The list reads `limit + 1` rows after the position of the cursor and cuts the page with `takePage`: the extra row only says that more follow. A cursor the list did not make (garbage, another list, an older format) is `400 bad_request` with reason `invalid_cursor`.

**After `gen:resource`:** put the rules of the resource here (a limit, a conflict, a per-user cap on create: the generator sets none) and test them in the spec.

## Step 7. Controller

The controller is a thin layer. Its routes belong to an authenticated group (next step), so each handler gets the id of the signed-in user as its second argument: no `requireUserId`, no `unauthorized()` branch. It takes the already validated payload via `getTypedPayload`, calls the service and returns its `AppResult`; the route turns it into the answer with `fromResult` (a value becomes the body with `status: 'success'`, an error the canonical error with its HTTP status). All the `context` fields (`httpData`, `responseData`, `session`, `auth`, `logger`) are described in [HttpContext in detail](/en/backend/controllers#httpcontext-in-detail).

```ts
// packages/backend/src/app/features/notes/note-controller.ts
import type {
    CreateNoteInput,
    GetNotesResponse,
    ListNotesQuery,
    NoteResponse,
} from 'shared/features/notes/schemas'

import type { HttpContext } from '#vendor/types/types.js'
import { getTypedPayload } from '#vendor/validation/get-typed-payload.js'
import type { SuccessValue } from '#app/http/contract-route.js'
import type { UserId } from '#app/shared/domain/ids.js'
import type { AppResult } from '#app/shared/errors/errors.js'
import { noteService } from './note-service.js'

// The notes of the signed-in user. The handlers belong to an authenticated group: each
// gets the user id and answers an AppResult the route turns into the body.

type Answer<TResponse> = Promise<AppResult<SuccessValue<TResponse>>>

export default {
    list: (
        context: HttpContext<unknown, ListNotesQuery>,
        userId: UserId,
    ): Answer<GetNotesResponse> => {
        const { cursor, limit } = context.httpData.query
        return noteService.list(userId, { cursor, limit })
    },

    create: (context: HttpContext<CreateNoteInput>, userId: UserId): Answer<NoteResponse> =>
        noteService.create(userId, getTypedPayload(context)),
}
```

The handlers are arrow properties: the route passes them as `handler: fromResult(NoteController.list)`, without `.bind`. The `Answer<…>` annotation ties each handler to its response type: if `create` answers something other than the success body of `NoteResponse`, `tsc` fails here. The generated `get`, `update` and `remove` read the path id as `ParamsOf<Contracts['get']>` and parse it with `NoteId.parse`: text that is not an id answers like a row of another user.

If an action has nothing to return (for example, a delete), a handler **not** wrapped in `fromResult` returns `null`: the response will be `204 No Content` with no body, while an explicitly set 201 or 202 is preserved. `fromResult` always answers a body, `{ ...value, status: 'success' }` (its value must be an object), so such a route passes its handler without it and maps an error itself (`respond` or `mapControllerError`). Details are in [Response without data](/en/backend/request-lifecycle#response-without-data). The generated `remove` answers `{ id }` instead, through `fromResult`. OpenAPI does not list the `204`: the operation of such a route shows `200`.

If the action answers another success status (`201` for a creation, `202` for background work accepted, `302` for a redirect), it takes two steps: the handler sets it itself (`context.responseData.status = 201`; for a `302`, also the `Location` header), and the route in step 8 declares the same `successStatus: 201`. [`success-status.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/success-status.spec.ts) checks them against the route table ([Routing → Documentation](/en/backend/routing#documentation)). `fromResult` keeps a status the handler set.

## Step 8. Contract and routes

Every HTTP route of the application is declared through a contract, with its schemas next to it ([ADR 0005](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0005-route-contracts.md), [Routing](/en/backend/routing#http-routes-defineroute)). ESLint forbids the helper for a route without a contract (`defineRawRoute`) in application code, and a route without a contract, without schemas next to it or without a response schema fails the test [`route-contracts.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/route-contracts.spec.ts). The notes need three parts: the contract in `shared/src/features/notes/`, the feature's `routes.ts` and one line in the route table.

**The contract.** It describes the method, the full path under the API prefix and the types of the body, query and response. The browser imports it, so the schemas are imported only as types (`import type`): at run time the contract is `{ method, path }`, and the frontend bundle gets no ArkType ([`check-bundle-graph`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/scripts/check-bundle-graph.mjs) fails on a value import of `schemas.ts`).

```ts
// packages/shared/src/features/notes/contract.ts
import { contract } from '../../contracts/core.js'
import type {
    CreateNoteInputSchema,
    GetNotesResponse,
    ListNotesQueryInput,
    NoteResponse,
} from './schemas.js'

// The client descriptor of the routes: the browser imports it, so the schemas are imported as
// types only (check-bundle-graph keeps ArkType out of the bundle).
export const noteContracts = {
    list: contract<undefined, ListNotesQueryInput, GetNotesResponse>()('get', '/notes'),
    create: contract<typeof CreateNoteInputSchema.inferIn, undefined, NoteResponse>()(
        'post',
        '/notes',
    ),
} as const
```

It is imported as `shared/features/notes/contract`, with no index to edit (no rebuild of `shared` needed). `route-contracts.spec.ts` finds the contract of every folder in `shared/src/features/` and checks that each of its routes is declared exactly once.

**The routes of the feature.** One `defineRoute` call ties the contract to its runtime schemas and its handler; the compiler checks them against each other there. Routes for the signed-in user only are declared with `defineAuthenticatedRoute` inside an `authenticatedGroup`:

```ts
// packages/backend/src/app/features/notes/routes.ts
import { noteContracts as contracts } from 'shared/features/notes/contract'
import {
    CreateNoteInputSchema,
    GetNotesResponseSchema,
    ListNotesQuerySchema,
    NoteResponseSchema,
} from 'shared/features/notes/schemas'

import {
    authenticatedGroup,
    defineAuthenticatedRoute,
    fromResult,
} from '#app/http/contract-route.js'
import NoteController from './note-controller.js'

// The notes of the signed-in user: each route names its contract and its schemas here
// (docs/adr/0005-route-contracts.md, "Схеми біля маршруту").
export const noteRoutes = authenticatedGroup({
    group: [
        defineAuthenticatedRoute({
            contract: contracts.list,
            schemas: { query: ListNotesQuerySchema, response: GetNotesResponseSchema },
            handler: fromResult(NoteController.list),
            description: 'A cursor page of the notes of the current user, newest first',
        }),
        defineAuthenticatedRoute({
            contract: contracts.create,
            schemas: { body: CreateNoteInputSchema, response: NoteResponseSchema },
            handler: fromResult(NoteController.create),
            description: 'Create a note',
        }),
    ],
    description: 'Notes routes',
    middlewares: ['session_web', 'csrf_guard'],
    prefix: 'notes',
})
```

**The route table.** [http-routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/http-routes.ts) only collects the routes of the features. Import the group after the other `#app/features/…/routes.js` imports and add it as the last element of the array, before `] satisfies HttpRouteList`:

```ts
import { noteRoutes } from '#app/features/notes/routes.js'
// ...
    noteRoutes,
] satisfies HttpRouteList
```

`http-routes.ts` is the one module outside a feature that may import its `routes.ts` (`layering.spec.ts`).

The route does not write `url`, `method`, `validator` or `ResponseSchema`: `defineRoute` takes the method and the path from the contract and the schemas from `schemas`. The contract path `/notes` must start with the group prefix `notes`, otherwise the server does not start. `schemas` is checked against the contract: if the input of `CreateNoteInputSchema` drifts from the contract's body type, or `list` gets no `response` schema, `pnpm typecheck` fails on that `schemas:` line. The handler's payload type is the output of the `body` schema, and its answer is compared with the `response` schema: if `create` returns something else, `tsc` fails on the `handler:` line.

`authenticatedGroup` runs the group's `middlewares` (`session_web` + `csrf_guard`, the same set as for the `avatar` group), then `auth_guard`, and the handler is never called without a signed-in user (`401`). So `POST` requires a session and a CSRF token (details in [Routing](/en/backend/routing) and [Middleware](/en/backend/middlewares)). A group that holds anonymous routes too declares those with `defineRoute` and wraps an authenticated one in `signedInRoute(defineAuthenticatedRoute(...))`.

**An admin route** needs a permission: add it to the group's `permissions` (`permissions: ['kb.write']`, checked as `can:kb.write` after `auth_guard`) or to the route's `middlewares` (`['can:kb.write']`; for WS `ws_can:<permission>`), a new permission goes into the catalog `shared/src/access`. Put the route and its permission into the independent table `HTTP_ROUTE_PERMISSION` (WS: `WS_ROUTE_PERMISSION`) in [`route-permissions.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/route-permissions.spec.ts), otherwise the matrix test fails. Details: [How to add a role or a permission](/en/reference/roles-capabilities#how-to-add-a-role-or-a-permission).

Middleware names are typed: the route and its group accept only the names of the HTTP kernel (`HttpMiddlewareName`), so a typo, a permission outside the catalog or a `ws_can:` name in an HTTP route fails `tsc`. The same holds for `queryArrays`: only keys of the contract's query ([Routing](/en/backend/routing#access-and-limits)).

The generated feature has the other three routes: `get` (`'get'`, `'/notes/:noteId'`), `update` (`'patch'`, a body type and a `body` schema) and `remove` (`'delete'`, no body, because `DELETE` does not read one: [Methods and request body](/en/backend/routing#methods-and-request-body); its revision is the query `?revision=`, `RemoveNoteQuerySchema`). Removing a route removes it in the contract, `routes.ts`, the controller, the service and their tests together (`route-contracts.spec.ts` checks that every contract has exactly one route).

**After `gen:resource`:** per route, add a `rateLimit` (create has none), a `maxBodySize` for a body over the 100 KB JSON default, or a permission; drop the routes the resource does not need.

**Calling from the frontend.** The frontend calls routes only through [`callApi`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/api-client.ts) (ESLint forbids direct `baseApi.http`/`baseApi.upload` outside `utils/api-client.ts`). It imports the contract as a value and the schemas only as types; a wrong body or an extra field is a compile error in the frontend. This is UI code, not part of the feature count above, and the generator does not write it:

```ts
// packages/frontend/src/endpoints/notes.ts
import type { CreateNoteInput } from 'shared/features/notes/schemas'
import { noteContracts } from 'shared/features/notes/contract'

export const noteApi = {
    // `cursor` is the `nextCursor` of the page before; absent for the first page.
    list: (cursor?: string) =>
        callApi(noteContracts.list, cursor === undefined ? {} : { query: { cursor } }),
    create: (body: CreateNoteInput) => callApi(noteContracts.create, { body }),
}
```

## Step 9. Service test

Service tests live next to the code and mock the repository module of the feature via `vi.mock`. They do not need a DB.

```ts
// packages/backend/src/app/features/notes/note-service.spec.ts
import { Result } from 'better-result'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { NoteId } from '#app/shared/domain/ids.js'
import { uid } from '../../../test-support/ids.js'

const repository = {
    create: vi.fn(),
    listForUser: vi.fn(),
}
vi.mock('./note-repository.js', () => ({ noteRepository: repository }))

const load = async () => (await import('./note-service.js')).noteService

const USER = uid(7)
const ID = 5n as NoteId
const row = {
    id: ID,
    userId: USER,
    title: 'Title',
    body: null,
    revision: 1,
    createdAt: new Date('2026-10-25T10:00:00.000Z'),
    updatedAt: new Date('2026-10-25T10:00:00.000Z'),
}

afterEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
})

describe('noteService', () => {
    it('lists the rows of the user as the wire form, with no cursor on the last page', async () => {
        repository.listForUser.mockResolvedValue([row])
        const result = await (await load()).list(USER, { limit: 20 })

        expect(repository.listForUser).toHaveBeenCalledWith(USER, { after: null, limit: 20 })
        expect(Result.isOk(result) ? result.value : result).toMatchObject({
            items: [{ id: '5' }],
            nextCursor: null,
        })
    })

    it('creates a row of the user, an absent body stored as null', async () => {
        repository.create.mockResolvedValue(row)
        const result = await (await load()).create(USER, { title: 'Title' })

        expect(repository.create).toHaveBeenCalledWith({ userId: USER, title: 'Title', body: null })
        expect(Result.isOk(result) ? result.value.item.title : result).toBe('Title')
    })

    it('lets a database failure reject instead of answering a result', async () => {
        repository.listForUser.mockRejectedValue(new Error('connection lost'))
        await expect((await load()).list(USER, { limit: 20 })).rejects.toThrow('connection lost')
    })
})
```

The transformer is not mocked here, so the test checks the real serialization (`5n` → `"5"`). A spec may cast to a brand (`5n as NoteId`): `local/no-brand-cast` does not run on tests. The generated spec also covers not found, a stale revision (`409`), an empty update and delete; `note-repository.pg.test.ts` races two changes from the same read on PostgreSQL.

## Step 10. Verification

```bash
pnpm typecheck
pnpm --filter backend test
npx eslint packages/backend/src/app/features/notes packages/backend/src/app/http \
  packages/backend/src/database packages/shared/src/features/notes
```

`pnpm typecheck` builds `shared` itself, and Vitest reads its sources: no manual rebuild. `make check` runs all of it and more (format, lint, the bundle graph, migration drift); the generated feature passes it as it is.

### Manual verification: requests and responses

Apply the migration and start the project:

```bash
pnpm --filter backend db:migrate
pnpm dev
```

The routes are protected by a session, so you have to log in first. As in the [first scenario](/en/guide/getting-started#the-same-with-curl), cookies are stored in `cookies.txt`, and the CSRF token comes from `GET /api/main/init`. Use the demo user from `SEED_USER_*`:

```bash
B=http://127.0.0.1:3000/api
O='origin: http://localhost:5173'   # curl does not add Origin itself, but the server requires it
csrf() { curl -s -b cookies.txt -c cookies.txt $B/main/init | sed -E 's/.*"csrfToken":"([^"]+)".*/\1/'; }

# log in
curl -s -o /dev/null -b cookies.txt -c cookies.txt -H "$O" -H 'content-type: application/json' \
  -H "x-csrf-token: $(csrf)" \
  -d '{"identifier":"user@example.com","password":"<user-password>"}' $B/auth/login

CSRF=$(csrf)   # the token is new after login
```

**Create a note:**

```bash
curl -s -b cookies.txt -H "$O" -H 'content-type: application/json' -H "x-csrf-token: $CSRF" \
  -d '{"title":"Buy milk","body":"2 liters"}' $B/notes
```

```json
{
    "item": {
        "id": "1",
        "revision": 1,
        "title": "Buy milk",
        "body": "2 liters",
        "createdAt": "2026-12-08T16:41:30.999Z",
        "updatedAt": "2026-12-08T16:41:30.999Z"
    },
    "status": "success"
}
```

Status `200`. The dates are always UTC (`Z`): the transformer returns `toIsoDateTime(date)`, whatever the time zone of the server. Without the `body` field the note is created too, and the response will have `"body": null`.

**Get the list** (newest first):

```bash
curl -s -b cookies.txt $B/notes
```

```json
{
    "items": [
        {
            "id": "2",
            "revision": 1,
            "title": "Call",
            "body": null,
            "createdAt": "2026-12-08T16:41:31.020Z",
            "updatedAt": "2026-12-08T16:41:31.020Z"
        },
        {
            "id": "1",
            "revision": 1,
            "title": "Buy milk",
            "body": "2 liters",
            "createdAt": "2026-12-08T16:41:30.999Z",
            "updatedAt": "2026-12-08T16:41:30.999Z"
        }
    ],
    "nextCursor": null,
    "status": "success"
}
```

**Failing requests.** Every row below was verified on a running server:

| Request                                 | Status | Response (abridged)                                                                                     | Stopped by                        |
| --------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------- | --------------------------------- |
| `GET /notes` without a cookie           | `401`  | `{"status":"error","code":"unauthorized","message":"Session expired or not found",...}`                 | `auth_guard`                      |
| `POST` with `{"title":""}`              | `422`  | `"code":"validation_failed"`, `"messages":["title must be non-empty"]`                                  | `CreateNoteInputSchema` schema    |
| `POST` with `{"title":"x","done":true}` | `422`  | `"messages":["done must be removed"]`                                                                   | `'+': 'reject'` in the schema     |
| `POST` with `content-type: text/plain`  | `415`  | `"code":"unsupported_media_type"`, `"allowedKinds":["json"]`                                            | core: the route accepts only JSON |
| `POST` without `x-csrf-token`           | `403`  | `{"status":"error","code":"csrf_invalid","message":"Invalid CSRF token","reason":"token_mismatch",...}` | `csrf_guard`                      |

`CSRF_ENFORCE` defaults to `true`, so such a request gets `403`. A request without an `Origin` header also gets `403`, but with `reason: "origin_mismatch"`. How the protection works is covered in [CSRF in plain words](/en/guide/csrf), with details in [CSRF](/en/backend/security#csrf).

You can check the same thing without curl in the [API Playground](/en/playground/): it shows the `notes` routes together with the body schema.

Before merging, go through the full Definition of Done from [AGENTS.md](https://github.com/Blazheiko/vibe-template/blob/main/AGENTS.md): `pnpm typecheck`, `pnpm lint`, `pnpm test` and the manual verification above.

## Common mistakes

- **Running the production build without building `shared`.** `pnpm --filter backend start` and Docker read `shared/dist/`: `pnpm build` builds it first. The dev server, Vitest and `pnpm typecheck` need no manual rebuild.
- **Importing a file of another feature directly**, not through its `index.ts`, or the feature's `routes.ts` from anywhere but `http-routes.ts`. `layering.spec.ts` fails on it.
- **Mocking another module than the service imports.** The service imports `./note-repository.js`; `vi.mock('./note-repository.js')` in its spec intercepts exactly that module.
- **Returning a `bigint` or a `Date` from a controller.** Always pass rows through the transformer.
- **Importing `schemas.ts` as a value in the frontend.** `import { CreateNoteInputSchema } from 'shared/features/notes/schemas'` brings ArkType into the browser bundle, and `check-bundle-graph` (part of `make check`) names it. The frontend imports the contract as a value and the schemas with `import type` only.
- **Throwing exceptions from a service.** Return `Result.err(...)`, and `mapControllerError` will set the HTTP status.

## Background job

A feature that needs periodic work (a clean-up, a retention) gets a scheduled job on top of a service method: `defineJob` in `app/scheduler/jobs/`, registered in `jobs/index.ts`, with `ctx.checkpoint()` passed down to every SQL step. The job must be idempotent and safe to run as two copies at once. See [Background jobs](/en/backend/scheduler#adding-a-job).

::: tip Next step
[Your project on the template](/en/guide/your-project): renaming, the interface and choosing integrations for your product.
:::
