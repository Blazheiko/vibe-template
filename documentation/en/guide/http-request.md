---
sidebar:
    group: first-day
    order: 40
    label: '4. From request to controller'
---

# From HTTP request to controller

This page answers the question "where does a controller get the request data from". You will need it when you write your first controller and want to know what has already been checked before it and what has not.

## In short: the path of a request

```text
HTTP request → server core (limits, body validation) → middleware → controller → service → response
```

- **The server core** parses the request and validates the body against a schema.
- **[Middleware](/en/reference/glossary#middleware)** (intermediate functions in the route's chain) attach the session, check the [CSRF](/en/reference/glossary#csrf) protection and that the user is signed in.
- **The controller** receives a single `context` argument, in which everything is already split into fields and typed, and calls a service.

The route → controller → service → repository layers are explained in [How the backend works](/en/guide/how-backend-works). Below, a single real request shows where each field of `context` comes from. The way back, from the controller to the response, is on the page [From controller to HTTP response](/en/guide/http-response).

## Request example

Let's take a route that has a body, a session [cookie](/en/reference/glossary#cookie) and service headers. On the account page the user changes the time zone and the font size:

```http
PATCH /api/account/profile HTTP/1.1
Host: localhost:3000
Origin: http://localhost:5173
Content-Type: application/json
Cookie: uapi=eyJzaWQiOi...
X-CSRF-Token: 7f3c9a...
Sec-Fetch-Site: same-site

{"timeZone": "Europe/Kyiv", "fontSize": 16}
```

The route has two parts. The contract in the `shared` package sets the method, the path and the types ([contracts/account.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/contracts/account.ts)):

```ts
<!--@include: ../../../packages/shared/src/contracts/account.ts#update-profile-->
```

The declaration in the feature's `routes.ts` names the body and response schemas and the controller ([features/account/routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/account/routes.ts)):

```ts
<!--@include: ../../../packages/backend/src/app/features/account/routes.ts#update-profile-route-->
```

This route sits in an `authenticatedGroup` with the prefix `account` and the middleware `session_web`, `csrf_guard`; the group adds `auth_guard` itself. [http-routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/http-routes.ts) only includes the feature groups (more in [Routing](/en/backend/routing#schemas-next-to-the-route-and-the-authenticated-group)).

`defineAuthenticatedRoute` takes the method and the path from the contract, and the body and response schemas from `schemas`, and puts them into the route's `validator` and `ResponseSchema` fields; the rest of the page talks about these fields.

## What a request consists of

| Part of the request                    | In the example                | Purpose                                                                                               |
| -------------------------------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------- |
| **Method**                             | `PATCH`                       | What to do: `GET` reads, `POST` creates, `PUT`/`PATCH` changes, `DELETE` deletes                      |
| **Path**                               | `/api/account/profile`        | Which resource. `api` is the API prefix, `account` is the group prefix, `profile` is the route's path |
| **Query** (after `?`)                  | none                          | Filters and settings, for example `?page=2`                                                           |
| **`Content-Type` header**              | `application/json`            | The format of the body                                                                                |
| **`Cookie` header**                    | `uapi=...`                    | The session cookie: the server recognizes the user by it                                              |
| **`X-CSRF-Token` header**              | `7f3c9a...`                   | The CSRF protection token, the frontend adds it by itself                                             |
| **`Origin`, `Sec-Fetch-Site` headers** | frontend address, `same-site` | Where the request came from; also for CSRF protection                                                 |
| **Body**                               | `{"timeZone": ...}`           | The data to save                                                                                      |
| **IP address**                         | not in the request text       | Taken from the TCP connection (or from `X-Forwarded-For` behind a trusted proxy)                      |

::: tip Cookie name
Locally the session cookie is called `uapi`. In production it gets the `__Host-` prefix (`__Host-uapi`), which the browser allows only for HTTPS. See [Sessions](/en/backend/auth).
:::

## Diagram: how fields get into `context`

```mermaid
flowchart TD
  subgraph REQ["HTTP request"]
    M["Method PATCH"]
    P["Path /api/account/profile"]
    Q["Query ?..."]
    H["Headers"]
    C["Cookie: uapi=..."]
    B["JSON body"]
    IP["Connection IP"]
  end

  subgraph CORE["Server core: before middleware"]
    S1["1. Request snapshot<br/>collectRequestMetadata"]
    S2["2. Rate limit by IP"]
    S3["3. Query validation<br/>queryValidator"]
    S4["4. Body reading and validation<br/>validator"]
  end

  subgraph HD["context.httpData"]
    HM["method: 'patch'"]
    HP["params: {} (no :parameters in the path)"]
    HQ["query: null or a typed object"]
    HH["headers: Map without cookie"]
    HC["cookies: Map { uapi → ... }"]
    HB["payload: { timeZone: ..., fontSize: 16 }"]
    HI["ip: '127.0.0.1'"]
  end

  subgraph MW["Route middleware"]
    W1["session_web<br/>cookie → context.session, context.auth"]
    W2["csrf_guard<br/>X-CSRF-Token against the session token"]
    W3["auth_guard<br/>not logged in → 401"]
  end

  CTL["Controller updateProfile(context, userId)"]

  M --> S1
  P --> S1
  Q --> S1
  H --> S1
  C --> S1
  IP --> S1
  S1 --> S2 --> S3 --> S4
  B --> S4
  S1 --> HM & HP & HH & HC & HI
  S3 --> HQ
  S4 --> HB
  HD --> W1 --> W2 --> W3 --> CTL
```

The order matters: cheap checks come first. The rate limit fires before the body is read, so the server does not spend memory on requests that will be rejected anyway. Query is validated before the body for the same reason.

## Step by step

### 1. Request snapshot

The uWebSockets.js request object lives only until the first `await`, so the core immediately and synchronously copies everything it needs from it (`collectRequestMetadata` in [server.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/server.ts)):

- **headers** → a `Map`, keys in lowercase (`content-type`, `x-csrf-token`). A header with an invalid name or value is skipped and logged. The `Cookie` header does **not** get here, so that session secrets do not accidentally end up in logs;
- **cookies** → a separate `Map` called `cookies`;
- **path parameters** (parts of the path such as `:id` in `/account/sessions/:id`) → a `params` object. Values are checked for length and character set; an invalid one gives `400`. Our route has no parameters, so `params` is an empty object;
- **IP** → from the connection, or from `X-Forwarded-For` if the request came through a trusted proxy ([Trust proxy](/en/backend/security#trust-proxy-and-ip-detection)).

### 2. Rate limit

First the general per-IP limit, then the route limit if it is set. Exceeding it gives `429`, and the request goes no further.

### 3. Query

If the route has a `queryValidator`, the string after `?` is validated by the schema, and an already typed object is put into `httpData.query`. If there is no schema, `query` is `null`: you cannot read a parameter "on a hunch", TypeScript will not allow it. An example with query is in [First route](/en/guide/first-endpoint).

### 4. Body

The body is read only for `POST`, `PUT` and `PATCH`. The core checks the size and `Content-Type`, parses the JSON and runs the result through the route's `validator`, an arktype schema from the `shared` package:

The body schema of this route ([update-profile.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/schemas/account/update-profile.ts)):

```ts
<!--@include: ../../../packages/shared/src/schemas/account/update-profile.ts-->
```

`'+': 'reject'` means an unknown field is an error, and `.narrow(...)` requires at least one field. If the body does not match the schema (for example, `"fontSize": 99` or an extra field `"role": "admin"`), the server responds `422 validation_failed`, and the controller is **not called**. So in the controller, `payload` is already guaranteed to have the right shape.

### 5. Creating the context

From everything collected, the core builds `httpData` and wraps it into `context` ([http-context.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/context/http-context.ts)). For our request, `httpData` looks like this:

```ts
{
    method: 'patch',
    allowInRecovery: false,           // service flags of the route
    sessionBootstrap: false,
    ip: '127.0.0.1',
    params: {},                       // no :parameters in the path
    query: null,                      // the route has no queryValidator
    payload: { timeZone: 'Europe/Kyiv', fontSize: 16 },
    headers: Map {
        'host' => 'localhost:3000',
        'origin' => 'http://localhost:5173',
        'content-type' => 'application/json',
        'x-csrf-token' => '7f3c9a...',
        'sec-fetch-site' => 'same-site',
    },
    cookies: Map { 'uapi' => 'eyJzaWQiOi...' },
    contentType: 'application/json',
    isJson: true,
    files: null,                      // files exist only in multipart/form-data
    hasFile: (name) => false,
}
```

The full type is `HttpData` in [vendor/types/types.d.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/types/types.d.ts); the core fills it in [server.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/server.ts).

The rest of the `context` fields:

| Field          | What it is                                                                         |
| -------------- | ---------------------------------------------------------------------------------- |
| `requestId`    | A unique request id, present in every log entry                                    |
| `logger`       | A logger that adds `requestId` by itself (and `userId` after login)                |
| `responseData` | Where middleware and the controller write the response status, headers and cookies |
| `session`      | An "empty" session for now; the `session_web` middleware will fill it              |
| `auth`         | "Nobody is logged in" for now; `session_web` will fill this too                    |
| `signal`       | An `AbortSignal` that fires if the client closed the connection                    |

### 6. Middleware

Middleware run one after another: first those set for the group, then those for the route. Each one can stop the request by not calling `next()`.

1. **`session_web`** takes the `uapi` cookie from `httpData.cookies`, finds the session in Redis and fills `context.session` and `context.auth`. After that, `context.auth.getUserId()` returns the user id.
2. **`csrf_guard`** for methods that change data compares `Sec-Fetch-Site`, `Origin` and the `X-CSRF-Token` header with the token stored in the session. More in [CSRF in plain words](/en/guide/csrf).
3. **`auth_guard`** checks `context.auth.check()`. If the user is not logged in, the response is `401` and the controller is not called.

### 7. Controller

Finally, the controller receives the ready `context` and the user id ([account-controller.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/account/account-controller.ts)):

```ts
<!--@include: ../../../packages/backend/src/app/features/account/account-controller.ts#update-profile-->
```

What happens here:

- **`userId: UserId`** is the second argument. `defineAuthenticatedRoute` passes it: it takes the id from `context.auth` and answers `401` itself when nobody is signed in. So the controller does not check the sign-in.
- **`HttpContext<UpdateProfileInput>`**: the first type parameter describes the body. So `getTypedPayload(context)` returns `{ name?: string; timeZone?: string | null; ... }`, and accessing a nonexistent field is a compile error. The second parameter (if needed) describes the query, the third one `params` (`ParamsOf` of the contract).
- **`params` are always strings.** In a route with `/:id` the value arrives as `'42'`; the controller itself turns it into an id (for example, `UserId.parse`) and treats a non-numeric id as "not found".
- **The controller knows nothing about HTTP details.** It does not parse JSON, does not read cookies and does not check CSRF: all of that is already done. Its job is to take data from `context`, call a service and turn the result into a response.

The core validates the returned object against the route's `ResponseSchema` and sends it to the client as JSON. How this happens: [From controller to HTTP response](/en/guide/http-response).

## Where to find what in `context`

| I want to know                   | Where to get it                                                                          |
| -------------------------------- | ---------------------------------------------------------------------------------------- |
| The id from the address (`/:id`) | `context.httpData.params.id` (a string; typed by `ParamsOf` of the contract)             |
| A parameter after `?`            | `context.httpData.query.name` (only if there is a `queryValidator`)                      |
| Data from the body               | `getTypedPayload(context)` (only if there is a `validator`)                              |
| Who is logged in                 | the `userId` argument (a `defineAuthenticatedRoute` route) or `context.auth.getUserId()` |
| A header                         | `context.httpData.headers.get('lowercase-name')`                                         |
| An uploaded file                 | `context.httpData.files` (a `multipart/form-data` request)                               |
| Set a status or cookie           | `context.responseData.status`, `context.responseData.setCookie(...)`                     |
| Write to the log                 | `context.logger.info(...)`                                                               |

## What next

- [From controller to HTTP response](/en/guide/http-response): the way back, how the object returned by the controller becomes a response.
- [First route](/en/guide/first-endpoint): add your own route with a query parameter and go through this path yourself.
- [Request lifecycle](/en/backend/request-lifecycle): the same topic for the experienced: body limits, error handling, WebSocket.
- [Middleware](/en/backend/middlewares) and [Validation](/en/backend/validation): how to write your own middleware and schema.
