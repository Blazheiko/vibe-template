---
sidebar:
    group: backend
    order: 125
---

# OpenAPI

`make openapi` (`pnpm --filter backend openapi`) writes an OpenAPI 3.1 document of the HTTP routes to `packages/backend/dist/openapi.json`. The file is generated output and is not committed; regenerate it after a route change. Feed it to a client generator or any OpenAPI viewer: the backend serves no UI for it.

The document is built from the same result as [`GET /<prefix>/doc/routes`](/en/backend/routing#route-introspection-and-api-playground), so it says neither more nor less than the route map:

1. [`serializeRoutesDoc`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/serialize-routes.ts) serializes the route table with the kernel's middlewares, as the server does for `/doc/routes`;
2. [`buildOpenApiDocument`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/openapi.ts) (the core) turns that result into OpenAPI. It reads only the serialized metadata, never a route object;
3. [`app/http/openapi-document.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/openapi-document.ts) gives it what belongs to the application: the session cookie name (`config/session.ts`), the CSRF header name (`config/csrf.ts`), the descriptions of both schemes and the error envelope `CanonicalErrorResponseSchema` from `shared/responses`.

The script ([`scripts/openapi.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/scripts/openapi.ts)) opens no connection and needs no service: the main Redis client is lazy (`connectMainRedis()` is called only by the server and the CLIs that use Redis), and the PG pools connect on their first query. Without `APP_KEY` (a fresh clone, CI) a random key for that process stands in: the document reads no secret. The cookie name follows `SESSION_COOKIE_HOST_PREFIX` of the environment the script runs in (`uapi` locally, `__Host-uapi` in a production-like one).

## What the document contains

| OpenAPI               | From the route map                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| path                  | The full path, `/<prefix>/…`, the way a client builds it (`contractPath`, or the group prefixes and `url`); `:name` becomes `{name}`.                                                                                                                                                                                                                                                                                                 |
| `parameters`          | `pathParams` as required string path parameters with the core's `pattern` and `maxLength` (`parameter-checker.ts`); the properties of `querySchema` as query parameters, by what a client sends (`string.integer.parse` is a string of digits).                                                                                                                                                                                       |
| `requestBody`         | `inputSchema` for each allowed body type. A multipart body is an object of the text fields of `inputSchema` plus one binary part (`contentMediaType: application/octet-stream`) for each of `files`, required unless declared optional. The body itself is required unless `{}` satisfies its schema (an empty form).                                                                                                                 |
| `responses`           | One entry per status in `responses`. The success (`200` or the declared `successStatus`) gets `outputSchema` without its error branch, a `302` a `Location` header and no body; every error status gets `#/components/schemas/ErrorResponse`. `default` covers an error the handler answers itself (`404`…). A `204` (a handler that returns `null`) is not listed: there is no `successStatus` for it, so the operation shows `200`. |
| `security`            | `security` of the route as one requirement (all schemes at once), or `[]`.                                                                                                                                                                                                                                                                                                                                                            |
| `x-middlewares`       | The middlewares the route runs, its groups' first.                                                                                                                                                                                                                                                                                                                                                                                    |
| `tags`, `operationId` | The first path segment under the prefix; the method and the path, a parameter as `By<Name>` (`post_avatar_upload`, `post_notifications_ById_read`).                                                                                                                                                                                                                                                                                   |
| `components.schemas`  | `ErrorResponse`: the canonical error envelope.                                                                                                                                                                                                                                                                                                                                                                                        |
| `securitySchemes`     | `sessionCookie` (`apiKey` in a cookie) and `csrfToken` (`apiKey` in a header), with the wire names of the configuration.                                                                                                                                                                                                                                                                                                              |

The statuses and the security are derived from what the route runs, its groups' middlewares included: see [Routing → Response format](/en/backend/routing#response-format-version-1). For example `POST /api/avatar/upload` names no middleware itself; its `authenticatedGroup` runs `session_web`, `csrf_guard` and `auth_guard`, so the operation needs `sessionCookie` and `csrfToken` and lists `200, 400, 401, 403, 413, 415, 422, 429, 503`. The OAuth `callback` declares `successStatus: 302`, so it lists `302` with `Location` instead of `200`. A `GET` behind `csrf_guard` needs no token: the guard checks unsafe methods only.

The CSRF check also compares `Sec-Fetch-Site` and, with `CSRF_STRICT_ORIGIN` (the default), the `Origin` or `Referer` of an unsafe request with the allowed origins (`CSRF_ALLOWED_ORIGINS`). A browser sends them; another client sends `Origin` itself. The description of `csrfToken` says so, since OpenAPI has no scheme for it.

Schemas are JSON Schema 2020-12 from ArkType (`toJsonSchema()`), the dialect of OpenAPI 3.1. What JSON Schema cannot say is left out, as on `/doc/routes`: a `.narrow()` predicate (the shape it narrows stays), a morph (described by its input), an `undefined` branch (`{ not: {} }`, which no JSON value matches).

## What it leaves out

- **WebSocket routes.** OpenAPI has no form for them; `/doc/routes` and the [API playground](/en/playground/) describe them.
- **Errors by status from the handler.** A `404` or `409` a controller answers is covered by `default`, not listed: no route declares them.

## Describing a middleware

A middleware tells the route map (and so the document) what it answers and what it needs with `describeMiddleware` from [`vendor/routing/middleware-doc.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/middleware-doc.ts). `csrf_guard` in [`app/http/csrf-guard.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/csrf-guard.ts):

<!-- snippet: packages/backend/src/app/http/csrf-guard.ts -->

```ts
export default describeMiddleware(csrfGuard, {
    responses: [{ status: 403, description: 'CSRF check failed' }],
    security: ['sessionCookie', 'csrfToken'],
    methods: [...UNSAFE_METHODS],
})
```

Every middleware of the kernel has a description: `app/http/kernel-middleware-docs.spec.ts` fails on one without, and a middleware that answers nothing carries an empty description (`{}`). The core names no middleware of the application: the descriptions are read through the kernel maps the server gets with the routes.

## Tests

- [`vendor/routing/openapi.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/openapi.spec.ts): paths, parameters, bodies, statuses and security on a small route table; the document is valid.
- [`app/http/openapi-document.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/openapi-document.spec.ts): the document of the real route table is valid OpenAPI 3.1, has one operation per HTTP route, a schema for every success answer and the wire names of the configuration.
- [`app/http/openapi-conformance.transport.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/openapi-conformance.transport.spec.ts): requests built from the document alone (path, path parameters, body, the cookie and header of its security) go through the real routes and kernel on a real uWebSockets.js server, and each answer has a listed status and matches its schema. The examples: a path parameter (`notifications/:id/read`), the multipart avatar upload, the middlewares a route inherits from its group, and one route answering `200`, `401`, `403` and `415`.

Validity is checked against the official OpenAPI 3.1 schema (a copy in [`test-support/openapi-3.1.schema.json`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/test-support/openapi-3.1.schema.json)) with Ajv, plus every Schema Object against JSON Schema 2020-12 and every `$ref`: [`test-support/openapi-validate.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/test-support/openapi-validate.ts). All three run in `pnpm test` and `make check`.
