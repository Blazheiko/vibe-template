---
sidebar:
    group: first-day
    order: 60
    label: '6. Your first route'
---

# First route

In 15 minutes you will add a `GET /api/hello` route to the backend that greets the user by name. There is no database, [migrations](/en/reference/glossary#migration) or [authorization](/en/reference/glossary#authentication-and-authorization) here: only the four layers that any request passes through. After this exercise, the full tutorial [How to add a feature](/en/backend/adding-a-feature) will be much easier to read.

::: info Before reading

- The project is running per the [Quick start](/en/guide/getting-started) (`pnpm dev`).
- You have read [How the backend works](/en/guide/how-backend-works): you know what a route, controller and service are.

:::

## What you will get

```bash
curl 'http://127.0.0.1:3000/api/hello?name=Olena'
```

```json
{ "status": "ok", "message": "Hello, Olena!" }
```

| Layer       | File                                                          | What it does                                                                                                         |
| ----------- | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Schemas     | `packages/shared/src/features/hello/schemas.ts`               | Which [query parameters](/en/reference/glossary#query-parameters) the route accepts and what the response looks like |
| Service     | `packages/backend/src/app/features/hello/hello-service.ts`    | Business rule: how to greet                                                                                          |
| Controller  | `packages/backend/src/app/features/hello/hello-controller.ts` | Takes the query, calls the service, builds the response                                                              |
| Contract    | `packages/shared/src/features/hello/contract.ts`              | The route's method, path and types for the backend and the frontend                                                  |
| Route       | `packages/backend/src/app/features/hello/routes.ts`           | Ties the contract to its schemas and the controller                                                                  |
| Route table | `packages/backend/src/app/routes/http-routes.ts`              | Adds the routes of the feature to the server                                                                         |

The backend part lives in one folder, `app/features/hello/`: a feature keeps its service, controller and routes side by side. Its schemas and contract live in `shared/src/features/hello/`, imported by that path: no index file is edited.

All the code below was actually added to a clean copy of the template and checked with `pnpm typecheck`, a test and `curl` requests.

## Step 1. The contract in `shared`

First we describe what the route accepts and what it returns. These descriptions live in the `shared` package so that both the backend and the frontend can import them: one file of schemas per feature, `packages/shared/src/features/<name>/schemas.ts`.

**Input.** The `name` parameter is optional (`?` in the key), from 1 to 50 characters. The schema language is [arktype](https://arktype.io/): the string `'1 <= string <= 50'` reads as "a string of length 1 to 50".

```ts
// packages/shared/src/features/hello/schemas.ts
import { type } from '@arktype/type'

import { CanonicalErrorResponseSchema } from '../../responses/error-response.js'

export const HelloQuerySchema = type({
    'name?': '1 <= string <= 50',
})

export type HelloQuery = typeof HelloQuerySchema.infer
```

`HelloQuery` is a plain TypeScript type `{ name?: string }`, inferred from the schema. The schema checks data at runtime, the type at compile time. You write one and get both.

**Response.** Either success with a message, or the template's standard error (`CanonicalErrorResponseSchema`). Add to the same file:

```ts
export const HelloResponseSchema = type.or(
    { status: "'ok'", message: 'string' },
    CanonicalErrorResponseSchema,
)
export type HelloResponse = typeof HelloResponseSchema.infer
```

The backend imports the file as `shared/features/hello/schemas` (the `./features/*/schemas` export of [packages/shared/package.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/package.json)): there is no index to add a line to. No rebuild of the package is needed: the backend dev server (`pnpm dev`) and the tests read `packages/shared/src` directly, and `pnpm typecheck` builds `shared` itself.

## Step 2. Service

The service is the place for business rules. Our rule: without a name we greet the world, we trim whitespace from the name, and a name made only of spaces is an error.

```ts
// packages/backend/src/app/features/hello/hello-service.ts
import { Result } from 'better-result'

import { badRequest, type AppResult } from '#app/services/shared/errors.js'

export const helloService = {
    greet(name?: string): AppResult<{ message: string }> {
        if (name === undefined) {
            return Result.ok({ message: 'Hello, world!' })
        }

        const trimmed = name.trim()
        if (trimmed === '') {
            return Result.err(badRequest('Name must not be blank'))
        }

        return Result.ok({ message: `Hello, ${trimmed}!` })
    },
}
```

Note:

- the service knows nothing about HTTP: no request, no status codes. It can be called from an HTTP controller, from WebSocket or from a test;
- an error is not thrown with `throw` but returned as `Result.err(...)`. The `AppResult` type forces the caller to check the result. The `badRequest` helper from [errors.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/services/shared/errors.ts) will later be turned into HTTP `400`.

Why won't an empty string get here, while a string of spaces will? The schema from step 1 rejects `name=` (length 0), while `name=%20%20` has length 2 and passes. Checking the shape of the data is done in the schema, checking the meaning in the service.

## Step 3. Controller

The controller translates HTTP into a service call and back. What is in `context` and how to work with it — see [HttpContext in detail](/en/backend/controllers#httpcontext-in-detail).

```ts
// packages/backend/src/app/features/hello/hello-controller.ts
import { Result } from 'better-result'
import type { HelloQuery, HelloResponse } from 'shared/features/hello/schemas'

import type { HttpContext } from '#vendor/types/types.js'
import { mapControllerError } from '#app/controllers/shared/controller-error.js'
import { helloService } from './hello-service.js'

export default {
    hello: (context: HttpContext<unknown, HelloQuery>): HelloResponse => {
        const result = helloService.greet(context.httpData.query.name)
        if (Result.isError(result)) {
            return mapControllerError(context, result.error)
        }

        return { status: 'ok', message: result.value.message }
    },
}
```

- `HttpContext<unknown, HelloQuery>`: the first parameter is the request body type (a GET has none), the second is the query type. Thanks to it, `context.httpData.query.name` has the type `string | undefined`.
- `mapControllerError` sets the HTTP status by the error type (`badRequest` → `400`) and builds a standard response with `code` and `message`.
- The return type `HelloResponse` comes from `shared`: if you return anything else, `pnpm typecheck` will show it.
- The service is imported by a relative path: it is a file of the same feature. The handler is an arrow property, so the route passes it without `.bind`.

## Step 4. Route

All that is left is to tell the server that `GET /api/hello` is handled by our controller. Every HTTP route of the template is declared through a **contract**, with its schemas next to it ([Routing](/en/backend/routing#http-routes-defineroute)), so there are three small changes here.

**The contract.** The method, the full path under the `api` prefix and the types of the query and the response. The schemas are imported only as types, so the frontend can import the contract without them. As in the existing contracts, the query type comes from [`QueryInputOf`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/schemas/query/types.ts): what a client may pass in the query string:

```ts
// packages/shared/src/features/hello/contract.ts
import { contract } from '../../contracts/core.js'
import type { QueryInputOf } from '../../schemas/query/types.js'
import type { HelloQuerySchema, HelloResponse } from './schemas.js'

export const helloContracts = {
    hello: contract<undefined, QueryInputOf<typeof HelloQuerySchema>, HelloResponse>()(
        'get',
        '/hello',
    ),
} as const
```

It is imported as `shared/features/hello/contract`, again with no index to edit.

**The route.** One `defineRoute` call ties the contract to the runtime schemas of the query and the response and to the controller. It checks them against the contract's types: if the keys of `HelloQuerySchema` drift from the contract's query, `pnpm typecheck` shows it on the `schemas:` line.

```ts
// packages/backend/src/app/features/hello/routes.ts
import { helloContracts } from 'shared/features/hello/contract'
import { HelloQuerySchema, HelloResponseSchema } from 'shared/features/hello/schemas'

import type { HttpRouteList } from '#app/routing/contract-types.js'
import { defineRoute } from '#app/routing/contract-route.js'
import HelloController from './hello-controller.js'

export const helloRoutes: HttpRouteList = [
    {
        group: [
            defineRoute({
                contract: helloContracts.hello,
                schemas: { query: HelloQuerySchema, response: HelloResponseSchema },
                handler: HelloController.hello,
                description: 'Say hello',
            }),
        ],
        description: 'Hello routes',
        middlewares: ['session_web', 'csrf_guard'],
        prefix: 'hello',
    },
]
```

**The route table.** Open [http-routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/routes/http-routes.ts): it collects the routes of every feature. Import the new routes after the other `#app/features/…/routes.js` imports and add them as the last element of the array, before `] satisfies HttpRouteList`:

```ts
import { helloRoutes } from '#app/features/hello/routes.js'
// ...
    ...helloRoutes,
] satisfies HttpRouteList
```

- The contract path `/hello` + the global `api` prefix = `/api/hello`. The group's `prefix: 'hello'` must be the start of the contract path, otherwise the server does not start.
- The `query` schema of the route — the core will check the query against it **before** calling the controller. Unknown parameters are rejected (a strict policy by default).
- The route is open to everyone: no sign-in is needed. `session_web` and `csrf_guard` make it a **web route**, one our frontend may call: a request without a cookie gets an anonymous session, and a `GET` needs no CSRF token. Every route outside the web groups is a public API route and is listed in [`web-and-api-routes.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/routes/web-and-api-routes.spec.ts) ([Web routes and public API](/en/backend/web-and-api-routes)). How to close a route to signed-out users is shown in [How to add a feature](/en/backend/adding-a-feature#step-8-contract-and-routes).
- The `response` schema describes the response for the API documentation and [API Playground](/en/playground/). During development the server also validates every controller response against it: if it does not match the schema, the client gets `500`, and the log contains the path to the field that did not match. See [Response validation](/en/backend/response-validation). Even before launch, TypeScript checks what the controller returns against the schema, so we keep the `HelloResponse` annotation in the controller ([Handler response type](/en/backend/routing#handler-response-type)).

`pnpm dev` will restart the backend by itself when you save the file.

## Step 5. Verification

```bash
B=http://127.0.0.1:3000/api
curl -s "$B/hello"
curl -s "$B/hello?name=Olena"
```

```json
{"status":"ok","message":"Hello, world!"}
{"status":"ok","message":"Hello, Olena!"}
```

Now break the request and see who stops it:

| Request                  | Status | Who responded                          | Response body (abridged)                                                     |
| ------------------------ | ------ | -------------------------------------- | ---------------------------------------------------------------------------- |
| `?name=%20%20` (spaces)  | `400`  | the service, the "non-blank name" rule | `{"status":"error","message":"Name must not be blank","code":"bad_request"}` |
| `?name=`                 | `422`  | the schema: length less than 1         | `"code":"validation_failed"`, `"messages":["name must be non-empty"]`        |
| `?nick=Olena`            | `422`  | the schema: unknown parameter          | `"messages":["nick must be removed"]`                                        |
| `?name=` + 51 characters | `422`  | the schema: length greater than 50     | `"messages":["name must be at most length 50 (was 51)"]`                     |

The full `422` response:

```json
{
    "status": "error",
    "code": "validation_failed",
    "message": "Validation failure",
    "details": {
        "kind": "validation",
        "messages": ["name must be non-empty"],
        "issues": [{ "path": "name", "message": "name must be non-empty" }]
    }
}
```

The `422` comes before your controller: the core checks the query earlier (see [How the backend works](/en/guide/how-backend-works#the-path-of-a-single-request)). Your code only receives data that already matches the schema.

## Step 6 (optional). A service test

The service is a plain function with no HTTP and no database, so the test is simple:

```ts
// packages/backend/src/app/features/hello/hello-service.spec.ts
import { Result } from 'better-result'
import { describe, expect, it } from 'vitest'
import { helloService } from './hello-service.js'

// `Result.isOk(result) ? result.value : result`: the value of an ok result, the result itself
// otherwise, so a wrong branch fails the assertion with what came back.
describe('helloService.greet', () => {
    it('greets the world when no name is given', () => {
        const result = helloService.greet()

        expect(Result.isOk(result) ? result.value.message : result).toBe('Hello, world!')
    })

    it('greets by trimmed name', () => {
        const result = helloService.greet('  Olena ')

        expect(Result.isOk(result) ? result.value.message : result).toBe('Hello, Olena!')
    })

    it('rejects a blank name with a BadRequest error', () => {
        const result = helloService.greet('   ')

        expect(Result.isError(result) ? result.error._tag : result).toBe('BadRequest')
    })
})
```

```bash
cd packages/backend && npx vitest run src/app/features/hello
```

Along with this test, run `src/architecture/layering.spec.ts`: it checks that the layers do not break the import rules (for example, a controller does not call a repository directly).

## What you just used

| Concept                     | Where in this exercise                                       | More                                                                     |
| --------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------ |
| Contract in `shared`        | `HelloQuerySchema`, `HelloResponseSchema`                    | [The shared package](/en/shared/), [Validation](/en/backend/validation)  |
| Runtime validation          | the route's `query` schema → `422`                           | [Validation](/en/backend/validation)                                     |
| `Result` instead of `throw` | `Result.ok` / `Result.err(badRequest(...))`                  | [Services](/en/backend/services)                                         |
| Error mapping               | `mapControllerError` → `400`                                 | [Controllers](/en/backend/controllers)                                   |
| Route declaration           | `defineRoute({ contract, schemas, handler })` in `routes.ts` | [Routing](/en/backend/routing) and [Middleware](/en/backend/middlewares) |

What is still missing here: a database, a session and route protection. The next step adds all of that.

::: tip Next step
[How to add a feature](/en/backend/adding-a-feature): the `notes` resource with a table, a migration, a repository, a transformer and routes for signed-in users only.
:::
