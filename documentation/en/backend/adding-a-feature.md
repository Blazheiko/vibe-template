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

This tutorial adds a new **`notes`** resource (the current user's notes) step by step, with two endpoints, `GET /api/notes` and `POST /api/notes`, and walks through every layer of the project architecture: shared schemas → Drizzle table and migration → repository → transformer → service → controller → contract and routes → Vitest unit test. The backend part of the feature lives in one folder, `app/features/notes/`: its repository, transformer, service, controller, routes and tests sit side by side, and [`layering.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/layering.spec.ts) checks the order of the layers inside it.

::: info Before you read
Work through the [First route](/en/guide/first-endpoint) exercise: it shows the same layers (schema → service → controller → route) without a database. This tutorial adds a table, a migration, a repository, a transformer and session protection for the route.
:::

::: tip A skill for the agent
Claude Code can walk these steps itself: the repository has the skill [`backend-feature`](https://github.com/Blazheiko/vibe-template/blob/main/.claude/skills/backend-feature/SKILL.md) (`.claude/skills/backend-feature/`). This page is the source of truth: if the skill and the tutorial disagree, the tutorial is right. Agents without skill support read this page directly.
:::

The overall picture of the layers is described in [Architecture](/en/backend/architecture), routing and middleware in [Routing](/en/backend/routing) and [Middleware](/en/backend/middlewares), working with the DB in [Database](/en/backend/database), and the path of a request in [Request lifecycle](/en/backend/request-lifecycle).

::: tip Verified in practice
All the code below was actually added to a clean copy of the repository, after which `pnpm typecheck`, the full `pnpm --filter backend test` (including the new `note-service.spec.ts`, the `layering.spec.ts` layer check and the `route-contracts.spec.ts` route check) and `npx eslint` for the changed files all passed, and the requests from step 10 were run against a live server. The existing features in `app/features/` (push subscriptions, notifications) were used as the model.
:::

## What will be created

| Layer             | File                                                             | Action    |
| ----------------- | ---------------------------------------------------------------- | --------- |
| Shared: input     | `packages/shared/src/schemas/note/create-note.ts`                | new       |
| Shared: input     | `packages/shared/src/schemas/index.ts`                           | edit      |
| Shared: responses | `packages/shared/src/responses/note-controller.ts`               | new       |
| Shared: responses | `packages/shared/src/responses/index.ts`                         | edit      |
| Table             | `packages/backend/src/database/schema.ts`                        | edit      |
| Row id            | `packages/backend/src/database/ids.ts`                           | edit      |
| Migration         | `packages/backend/src/drizzle/migrations/<timestamp>_add_notes/` | generated |
| Repository        | `packages/backend/src/app/features/notes/note-repository.ts`     | new       |
| Transformer       | `packages/backend/src/app/features/notes/note-transformer.ts`    | new       |
| Service           | `packages/backend/src/app/features/notes/note-service.ts`        | new       |
| Controller        | `packages/backend/src/app/features/notes/note-controller.ts`     | new       |
| Shared: contract  | `packages/shared/src/contracts/notes.ts`                         | new       |
| Shared: contract  | `packages/shared/src/contracts/index.ts`                         | edit      |
| Routes            | `packages/backend/src/app/features/notes/routes.ts`              | new       |
| Route table       | `packages/backend/src/app/routes/http-routes.ts`                 | edit      |
| Frontend call     | `packages/frontend/src/utils/api.ts`                             | edit      |
| Test              | `packages/backend/src/app/features/notes/note-service.spec.ts`   | new       |

17 files: 9 new, 7 edits and the generated migration. There is no barrel to edit for the repository or the transformer (they are files of the feature, not of `app/repositories` and `app/transformers`), and no schema registry: the schemas of a route are named next to it in `routes.ts`.

## Step 1. Input schema in `shared`

Input payloads are described with ArkType schemas in `packages/shared/src/schemas/<domain>/`. The `"+": "reject"` key forbids extra fields, just like in [create-subscription.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/schemas/push-subscription/create-subscription.ts).

```ts
// packages/shared/src/schemas/note/create-note.ts
import { type } from '@arktype/type'

export const CreateNoteInputSchema = type({
    title: '1 <= string <= 200',
    'body?': 'string <= 5000',
    '+': 'reject',
})

export type CreateNoteInput = typeof CreateNoteInputSchema.infer
```

Export the schema and the type from [packages/shared/src/schemas/index.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/schemas/index.ts) (they are imported from there as `shared/schemas`):

```ts
export { CreateNoteInputSchema, type CreateNoteInput } from './note/create-note.js'
```

## Step 2. Response schemas in `shared`

Controller responses live in `packages/shared/src/responses/` and are built as `type.or(<success>, CanonicalErrorResponseSchema)`, see [push-subscription-controller.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/responses/push-subscription-controller.ts) and [error-response.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/responses/error-response.ts). The `Note` type is the public contract that the transformer returns. The server checks every response of the route against this schema in any environment: a mismatch gives a `500`, and an extra field is a `500` outside production and is stripped in production (the `log` mode) — see [Response validation](/en/backend/response-validation).

```ts
// packages/shared/src/responses/note-controller.ts
import { type } from '@arktype/type'
import { EntityIdSchema } from '../brands/ids.js'
import { CanonicalErrorResponseSchema } from './error-response.js'

export const NoteSchema = type({
    id: EntityIdSchema,
    title: 'string',
    body: 'string | null',
    created_at: 'string | null',
})
export type Note = typeof NoteSchema.infer

export const GetNotesResponseSchema = type.or(
    { status: "'success'", notes: NoteSchema.array() },
    CanonicalErrorResponseSchema,
)
export type GetNotesResponse = typeof GetNotesResponseSchema.infer

export const CreateNoteResponseSchema = type.or(
    { status: "'success'", note: NoteSchema },
    CanonicalErrorResponseSchema,
)
export type CreateNoteResponse = typeof CreateNoteResponseSchema.infer
```

Add a line to [packages/shared/src/responses/index.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/responses/index.ts):

```ts
export * from './note-controller.js'
```

No manual rebuild of the package is needed. The dev server (`pnpm dev`) and Vitest read `src/` through the `shared-source` condition (see `exports` in [packages/shared/package.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/package.json)), and `pnpm typecheck` and `pnpm lint` build `dist/`, which they read the types from, incrementally themselves (`tsc --build`).

## Step 3. Table and migration

Add the table to the end of [packages/backend/src/database/schema.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/schema.ts). All the helpers you need (`pgTable`, `bigserial`, `bigint`, `varchar`, `text`, `timestamp`, `index`) are already imported there, and `users` is declared higher up in the file.

The id of a row is a branded type ([ADR 0007](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0007-branded-types.md)): declare it once in [database/ids.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/ids.ts) as `export const NoteId = defineRowId('NoteId')` and `export type NoteId = RowIdOf<typeof NoteId>`, and add `NoteId` to the `import type` of `schema.ts`. The value holds the constructors: `NoteId.parse(raw)` for an id from a path or a query (`null` when the text is not an id), `NoteId.of(raw)` for an id the app wrote itself; [app/domain/ids.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/domain/ids.ts) re-exports them, and `toEntityId` takes the brand of any row id. `.$type<…>()` changes only the TypeScript type: the migration is the same. Then a note id and a user id cannot be swapped, and outside text becomes a `NoteId` only through `NoteId.parse`; a cast (`as NoteId`) outside `app/domain` and `database/ids.ts` is an ESLint error (`local/no-brand-cast`), and so is a cast to a container of the brand (`as NoteId[]`, `as Promise<NoteId>`, `as Record<string, NoteId>`) or to a type parameter constrained to it (feat-271).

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
        createdAt: timestamp('created_at').notNull().defaultNow(),
    },
    (table) => [index('notes_user_id_idx').on(table.userId)],
)
```

::: warning Time zone
A `timestamp` column without a time zone: Drizzle writes and reads a JS `Date` as UTC, while `now()` is evaluated in the PostgreSQL session's time zone. That is why all application connections and `db:seed` are opened with `TimeZone=UTC` ([`pool-options.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/pool-options.ts)), and `created_at` does not shift even if the PostgreSQL server is configured with a different zone. A direct SQL client (psql etc.) sees values in UTC only if it sets `SET TimeZone = 'UTC'` itself.
:::

Generate the migration ([drizzle.config.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/drizzle.config.ts) writes them to `src/drizzle/migrations` in the "folder per migration" format):

```bash
pnpm --filter backend db:generate --name add_notes
```

`drizzle-kit generate` compares the schema with the previous snapshots and **does not need a running DB**. The result is `src/drizzle/migrations/<timestamp>_add_notes/migration.sql`:

```sql
CREATE TABLE "notes" (
	"id" bigserial PRIMARY KEY,
	"user_id" bigint NOT NULL,
	"title" varchar(200) NOT NULL,
	"body" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "notes_user_id_idx" ON "notes" ("user_id");--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;
```

To apply the migration to a live DB, run `pnpm --filter backend db:migrate` (you need PostgreSQL configured with the `PGSQL_*` settings). In this example the relation goes only through `userId`, so we leave [relations.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/relations.ts) unchanged.

## Step 4. Repository

The repository is the only place where Drizzle queries are run. Its methods take branded ids, the owner first: `findForUser(userId, id)`, `update(userId, id, data)` (ADR 0007, Р11). The pattern is taken from [push-subscription-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/push-subscriptions/push-subscription-repository.ts): row types via `InferSelectModel` / `InferInsertModel`, an `I...Repository` interface and an implementation object. A file whose name ends in `-repository.ts` is the repository layer of the feature; the layer rules apply to it by its name.

```ts
// packages/backend/src/app/features/notes/note-repository.ts
import { desc, eq } from 'drizzle-orm'
import type { InferInsertModel, InferSelectModel } from 'drizzle-orm'

import { db } from '#database/db.js'
import { notes } from '#database/schema.js'
import type { UserId } from '#app/domain/ids.js'

export type NoteRow = InferSelectModel<typeof notes>
export type NoteInsert = InferInsertModel<typeof notes>

export interface INoteRepository {
    create(data: NoteInsert): Promise<NoteRow>
    findByUserId(userId: UserId): Promise<NoteRow[]>
}

export const noteRepository: INoteRepository = {
    async create(data) {
        const [created] = await db.insert(notes).values(data).returning()
        if (created === undefined) {
            throw new Error('Failed to create note')
        }
        return created
    },

    async findByUserId(userId) {
        return await db
            .select()
            .from(notes)
            .where(eq(notes.userId, userId))
            .orderBy(desc(notes.createdAt))
    },
}
```

The service and the transformer of the feature import it by a relative path (`./note-repository.js`). Nothing outside the feature does: another feature reaches `notes` only through its `index.ts` (if it ever needs one), and `index.ts` exports no repository ([`layering.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/layering.spec.ts)).

## Step 5. Transformer

The transformer turns a DB row into a public DTO: an id → `EntityId` with `toEntityId` (a string on the wire; the response schema declares `EntityIdSchema`), `Date` → a UTC ISO string via `toISOString()` (a field the schema declares `IsoDateTimeSchema` gets `toIsoDateTime(date)` from `shared/brand`), as in [push-subscription-transformer.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/push-subscriptions/push-subscription-transformer.ts). Internal fields (`userId`) are not exposed: the transformer lists the fields of the answer explicitly, so a new column does not reach the API until it is added here.

```ts
// packages/backend/src/app/features/notes/note-transformer.ts
import type { Note } from 'shared/responses'

import { toEntityId } from '#app/domain/ids.js'
import type { NoteRow } from './note-repository.js'

export const noteTransformer = {
    serialize(note: NoteRow): Note {
        return {
            id: toEntityId(note.id),
            title: note.title,
            body: note.body,
            created_at: note.createdAt.toISOString(),
        }
    },

    serializeArray(notes: NoteRow[]): Note[] {
        return notes.map((n) => noteTransformer.serialize(n))
    },
}
```

The transformer imports only the row type of the repository (`import type`): at run time it imports no repository and no service.

## Step 6. Service

The service holds the business logic. It returns expected outcomes (not found, conflict, limit) as `AppResult<T>` (a `Result` from `better-result`, see [errors.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/services/shared/errors.ts)). Repository calls are not wrapped: a DB failure is thrown, and the transport responds with 500, a log entry and a Sentry event ([ADR 0004](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0004-result-for-expected-outcomes.md)).

```ts
// packages/backend/src/app/features/notes/note-service.ts
import { Result } from 'better-result'
import type { CreateNoteInput } from 'shared/schemas'
import type { Note } from 'shared/responses'

import type { UserId } from '#app/domain/ids.js'
import type { AppResult } from '#app/services/shared/errors.js'
import { noteRepository } from './note-repository.js'
import { noteTransformer } from './note-transformer.js'

export const noteService = {
    async getNotes(userId: UserId): Promise<AppResult<{ notes: Note[] }>> {
        const rows = await noteRepository.findByUserId(userId)
        return Result.ok({ notes: noteTransformer.serializeArray(rows) })
    },

    async createNote(userId: UserId, payload: CreateNoteInput): Promise<AppResult<{ note: Note }>> {
        const created = await noteRepository.create({
            userId,
            title: payload.title,
            body: payload.body ?? null,
        })
        return Result.ok({ note: noteTransformer.serialize(created) })
    },
}
```

## Step 7. Controller

The controller is a thin layer. Its routes belong to an authenticated group (next step), so each handler gets the id of the signed-in user as its second argument: no `requireUserId`, no `unauthorized()` branch. It takes the already validated payload via `getTypedPayload`, calls the service and returns its `AppResult`; the route turns it into the answer with `fromResult` (a value becomes the body with `status: 'success'`, an error the canonical error with its HTTP status). All the `context` fields (`httpData`, `responseData`, `session`, `auth`, `logger`) are described in [HttpContext in detail](/en/backend/controllers#httpcontext-in-detail). The structure is taken from [notification-controller.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/notifications/notification-controller.ts).

```ts
// packages/backend/src/app/features/notes/note-controller.ts
import type { CreateNoteInput } from 'shared/schemas'
import type { CreateNoteResponse, GetNotesResponse } from 'shared/responses'

import type { HttpContext } from '#vendor/types/types.js'
import { getTypedPayload } from '#vendor/utils/validation/get-typed-payload.js'
import type { UserId } from '#app/domain/ids.js'
import type { SuccessValue } from '#app/routing/contract-route.js'
import type { AppResult } from '#app/services/shared/errors.js'
import { noteService } from './note-service.js'

/** What a handler answers: the success body of the response, without `status`, or an error. */
type Answer<TResponse> = Promise<AppResult<SuccessValue<TResponse>>>

export default {
    getNotes: (_context: HttpContext, userId: UserId): Answer<GetNotesResponse> =>
        noteService.getNotes(userId),

    createNote: (
        context: HttpContext<CreateNoteInput>,
        userId: UserId,
    ): Answer<CreateNoteResponse> => noteService.createNote(userId, getTypedPayload(context)),
}
```

The handlers are arrow properties: the route passes them as `handler: fromResult(NoteController.getNotes)`, without `.bind`. The `Answer<…>` annotation ties each handler to its response type: if `createNote` answers something other than the success body of `CreateNoteResponse`, `tsc` fails here.

If an action has nothing to return (for example, a delete), a handler **not** wrapped in `fromResult` returns `null`: the response will be `204 No Content` with no body, while an explicitly set 201 or 202 is preserved. `fromResult` always answers a body, `{ ...value, status: 'success' }` (its value must be an object), so such a route passes its handler without it and maps an error itself (`respond` or `mapControllerError`). Details are in [Response without data](/en/backend/request-lifecycle#response-without-data).

## Step 8. Contract and routes

Every HTTP route of the application is declared through a contract, with its schemas next to it ([ADR 0005](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0005-route-contracts.md), [Routing](/en/backend/routing#http-routes-defineroute)). ESLint forbids the helper for a route without a contract (`defineRawRoute`) in application code, and a route without a contract, without schemas next to it or without a response schema fails the test [`route-contracts.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/routes/route-contracts.spec.ts). The notes need three parts: a contract in `shared`, the feature's `routes.ts` and one line in the route table.

**The contract.** It describes the method, the full path under the API prefix and the types of the body, query and response. The schemas are imported only as types (`import type`), so they do not reach the browser bundle. The model is [push-subscriptions.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/contracts/push-subscriptions.ts):

```ts
// packages/shared/src/contracts/notes.ts
import type { CreateNoteInputSchema } from '../schemas/note/create-note.js'
import type { CreateNoteResponse, GetNotesResponse } from '../responses/note-controller.js'
import { contract } from './core.js'

export const noteContracts = {
    list: contract<undefined, undefined, GetNotesResponse>()('get', '/notes'),
    create: contract<typeof CreateNoteInputSchema.inferIn, undefined, CreateNoteResponse>()(
        'post',
        '/notes',
    ),
} as const
```

Export the group from [packages/shared/src/contracts/index.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/contracts/index.ts) (it is imported from there as `shared/contracts`) (no rebuild of `shared` needed):

```ts
export { noteContracts } from './notes.js'
```

**The routes of the feature.** One `defineRoute` call ties the contract to its runtime schemas and its handler; the compiler checks them against each other there. Routes for the signed-in user only are declared with `defineAuthenticatedRoute` inside an `authenticatedGroup`, the model is [notifications/routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/notifications/routes.ts):

```ts
// packages/backend/src/app/features/notes/routes.ts
import { CreateNoteInputSchema } from 'shared/schemas'
import { CreateNoteResponseSchema, GetNotesResponseSchema } from 'shared/responses'
import { noteContracts as contracts } from 'shared/contracts'

import {
    authenticatedGroup,
    defineAuthenticatedRoute,
    fromResult,
} from '#app/routing/contract-route.js'
import NoteController from './note-controller.js'

export const noteRoutes = authenticatedGroup({
    group: [
        defineAuthenticatedRoute({
            contract: contracts.list,
            schemas: { response: GetNotesResponseSchema },
            handler: fromResult(NoteController.getNotes),
            description: 'List notes of the current user',
        }),
        defineAuthenticatedRoute({
            contract: contracts.create,
            schemas: { body: CreateNoteInputSchema, response: CreateNoteResponseSchema },
            handler: fromResult(NoteController.createNote),
            description: 'Create a note for the current user',
        }),
    ],
    description: 'Note routes',
    middlewares: ['session_web', 'csrf_guard'],
    prefix: 'notes',
})
```

**The route table.** [http-routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/routes/http-routes.ts) only collects the routes of the features. Import the group and add it as the last element of the array, before `] satisfies HttpRouteList`:

```ts
import { noteRoutes } from '#app/features/notes/routes.js'
// ...
    noteRoutes,
] satisfies HttpRouteList
```

`http-routes.ts` is the one module outside a feature that may import its `routes.ts` (`layering.spec.ts`).

The route does not write `url`, `method`, `validator` or `ResponseSchema`: `defineRoute` takes the method and the path from the contract and the schemas from `schemas`. The contract path `/notes` must start with the group prefix `notes`, otherwise the server does not start. `schemas` is checked against the contract: if the input of `CreateNoteInputSchema` drifts from the contract's body type, or `list` gets no `response` schema, `pnpm typecheck` fails on that `schemas:` line. The handler's payload type is the output of the `body` schema, and its answer is compared with the `response` schema: if `createNote` returns something else, `tsc` fails on the `handler:` line.

`authenticatedGroup` runs the group's `middlewares` (`session_web` + `csrf_guard`, the same set as for the `avatar` group), then `auth_guard`, and the handler is never called without a signed-in user (`401`). So `POST` requires a session and a CSRF token (details in [Routing](/en/backend/routing) and [Middleware](/en/backend/middlewares)). A group that holds anonymous routes too declares those with `defineRoute` and wraps an authenticated one in `signedInRoute(defineAuthenticatedRoute(...))`.

**An admin route** needs a permission: add it to the group's `permissions` (`permissions: ['kb.write']`, checked as `can:kb.write` after `auth_guard`) or to the route's `middlewares` (`['can:kb.write']`; for WS `ws_can:<permission>`), a new permission goes into the catalog `shared/src/access`. Put the route and its permission into the independent table `HTTP_ROUTE_PERMISSION` (WS: `WS_ROUTE_PERMISSION`) in [`route-permissions.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/routes/route-permissions.spec.ts), otherwise the matrix test fails. Details: [How to add a role or a permission](/en/reference/roles-capabilities#how-to-add-a-role-or-a-permission).

Middleware names are typed: the route and its group accept only the names of the HTTP kernel (`HttpMiddlewareName`), so a typo, a permission outside the catalog or a `ws_can:` name in an HTTP route fails `tsc`. The same holds for `queryArrays`: only keys of the contract's query ([Routing](/en/backend/routing#access-and-limits)).

If you add updating or deleting a note: for a partial update declare a `'patch'` contract with a body type and a `body` schema in `schemas`, and for deletion a `'delete'` contract with the path `'/notes/:id'` and no body, because `DELETE` does not read a body ([Methods and request body](/en/backend/routing#methods-and-request-body)). The handler reads `:id` as `ParamsOf<typeof noteContracts.remove>`, and parses it with `NoteId.parse`.

**Calling from the frontend.** The frontend calls routes only through [`callApi`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/api-client.ts) (ESLint forbids direct `baseApi.http`/`baseApi.upload` outside `utils/api-client.ts`). A wrong body or an extra field is a compile error in the frontend:

```ts
// packages/frontend/src/utils/api.ts
import type { CreateNoteInput } from 'shared/schemas'
import { noteContracts } from 'shared/contracts'

export const noteApi = {
    list: () => callApi(noteContracts.list),
    create: (body: CreateNoteInput) => callApi(noteContracts.create, { body }),
}
```

## Step 9. Service test

Service tests live next to the code and mock the repository module of the feature via `vi.mock`, as in [push-subscription-service.spec.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/push-subscriptions/push-subscription-service.spec.ts). They do not need a DB.

```ts
// packages/backend/src/app/features/notes/note-service.spec.ts
import { Result } from 'better-result'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { uid } from '../../../test-support/ids.js'

const noteRepositoryMock = {
    create: vi.fn(),
    findByUserId: vi.fn(),
}

vi.mock('./note-repository.js', () => ({
    noteRepository: noteRepositoryMock,
}))

async function loadNoteService() {
    return import('./note-service.js')
}

afterEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
})

describe('noteService', () => {
    it('returns serialized notes of the user', async () => {
        noteRepositoryMock.findByUserId.mockResolvedValue([
            {
                id: 1n,
                userId: uid(7),
                title: 'Hello',
                body: null,
                createdAt: new Date('2026-01-01T00:00:00.000Z'),
            },
        ])

        const { noteService } = await loadNoteService()
        const result = await noteService.getNotes(uid(7))

        expect(noteRepositoryMock.findByUserId).toHaveBeenCalledWith(uid(7))
        // The value of an ok result, the result itself otherwise (and the assertion fails).
        expect(Result.isOk(result) ? result.value.notes : result).toMatchObject([
            { id: '1', title: 'Hello', body: null },
        ])
    })

    it('creates a note with body defaulting to null', async () => {
        noteRepositoryMock.create.mockImplementation((data: Record<string, unknown>) =>
            Promise.resolve({ id: 2n, createdAt: new Date(), ...data }),
        )

        const { noteService } = await loadNoteService()
        const result = await noteService.createNote(uid(7), { title: 'Todo' })

        expect(noteRepositoryMock.create).toHaveBeenCalledWith({
            userId: uid(7),
            title: 'Todo',
            body: null,
        })
        expect(Result.isOk(result) ? result.value.note.id : result).toBe('2')
    })

    // An unexpected failure is not a Result: it reaches the HTTP layer, which answers 500.
    it('lets a repository failure through: the HTTP layer answers 500', async () => {
        noteRepositoryMock.findByUserId.mockRejectedValue(new Error('db down'))

        const { noteService } = await loadNoteService()

        await expect(noteService.getNotes(uid(7))).rejects.toThrow('db down')
    })
})
```

The transformer is not mocked here, so the test checks the real serialization (`1n` → `"1"`).

## Step 10. Verification

```bash
pnpm typecheck
pnpm --filter backend test
npx eslint packages/backend/src/app/features/notes packages/backend/src/app/routes \
  packages/shared/src/schemas/note packages/shared/src/responses/note-controller.ts \
  packages/shared/src/contracts/notes.ts
```

`pnpm typecheck` builds `shared` itself, and Vitest reads its sources: no manual rebuild.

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
    "note": {
        "id": "1",
        "title": "Buy milk",
        "body": "2 liters",
        "created_at": "2026-10-25T15:23:05.794Z"
    },
    "status": "success"
}
```

Status `200`. `created_at` is always UTC (`Z`): the transformer returns `toISOString()`, whatever the time zone of the server. Without the `body` field the note is created too, and the response will have `"body": null`.

**Get the list** (newest first):

```bash
curl -s -b cookies.txt $B/notes
```

```json
{
    "notes": [
        {
            "id": "2",
            "title": "Call",
            "body": null,
            "created_at": "2026-10-25T15:23:05.810Z"
        },
        {
            "id": "1",
            "title": "Buy milk",
            "body": "2 liters",
            "created_at": "2026-10-25T15:23:05.794Z"
        }
    ],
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
- **Throwing exceptions from a service.** Return `Result.err(...)`, and `mapControllerError` will set the HTTP status.

## Background job

A feature that needs periodic work (a clean-up, a retention) gets a scheduled job on top of a service method: `defineJob` in `app/scheduler/jobs/`, registered in `jobs/index.ts`, with `ctx.checkpoint()` passed down to every SQL step. The job must be idempotent and safe to run as two copies at once. See [Background jobs](/en/backend/scheduler#adding-a-job).

::: tip Next step
[Your project on the template](/en/guide/your-project): renaming, the interface and choosing integrations for your product.
:::
