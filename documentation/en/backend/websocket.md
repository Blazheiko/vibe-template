---
sidebar:
    group: backend
    order: 210
---

# WebSocket

The backend keeps a single WebSocket endpoint `/<pathPrefix>/websocket` (by default `/api/websocket`) on the same uWebSockets.js server as HTTP. Through it, the client calls WS routes in a request-response style, and the server sends push events (`broadcast:*`). The general upgrade and message path is described on the [Request lifecycle](/en/backend/request-lifecycle) page, the token scheme in the [WebSocket authorization](/en/backend/auth#websocket-authorization) section, and the `defineWsRoute` syntax on the [Routing](/en/backend/routing) and [Middleware](/en/backend/middlewares) pages. This page collects everything specific to WS: the server structure, the protocol, push events, heartbeat, the client and the limits.

## How the client connects

A [WebSocket](/en/reference/glossary#websocket) is a lasting connection through which the server can send a message by itself, without a request from the browser. The browser `WebSocket` cannot send an authorization header, and the backend does not read the [session](/en/reference/glossary#session) [cookie](/en/reference/glossary#cookie) when the connection opens. So a signed-in client connects in two steps:

1. With an ordinary HTTP request carrying the session cookie it takes a **one-time WS token**: `GET /api/main/update-ws-token` answers `{ status: 'ok', wsUrl, wsToken }`. The token lives 60 seconds.
2. It opens the connection to `wsUrl` and passes the token as the first subprotocol (`Sec-WebSocket-Protocol`). The server checks the token, finds the session through it and deletes the token: it opens nothing a second time.

You can try it in the browser console on an app page, signed in (`make dev`, `http://localhost:5173`):

```js
const res = await fetch('/api/main/update-ws-token', { credentials: 'include' })
const { wsUrl, wsToken } = await res.json()
const ws = new WebSocket(wsUrl, [wsToken, 'app-web'])
ws.onmessage = (event) => console.log(event.data)
```

The first message must be `service:connection_established` (followed by `service:connection_ready`):

```json
{
    "event": "service:connection_established",
    "status": "200",
    "error": null,
    "timestamp": 1760000000000,
    "data": { "socket_id": "…", "activity_timeout": 30 }
}
```

| If it is not so                                       | Cause                                                                                                                                                                                                                                                            |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fetch` answers `401`                                 | you are not signed in: sign in and repeat                                                                                                                                                                                                                        |
| the connection closes at once with code `1006`        | the token was already used or 60 s passed: take a new one (`update-ws-token`); every connection takes its own                                                                                                                                                    |
| `fetch` answers `403` with `reason: recovery_session` | this is a recovery session after an MFA recovery code: `update-ws-token` is not allowed in it, it opens no WebSocket ([MFA](/en/backend/mfa#recovery))                                                                                                           |
| `wsToken` and `wsUrl` are empty                       | a recovery session whose window (`MFA_RECOVERY_WINDOW_SECONDS`) has passed: no token is issued for it ([`generate-ws-token-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/generate-ws-token-service.ts)) |

The app does the same in [`useWebSocketConnection.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/composables/useWebSocketConnection.ts) and takes a new token before every reconnect. The details of each step are in the [Connecting](#connecting) section below.

## In brief, by example: send an event from the server

**Task:** when a user creates a note, all of their open tabs must learn about it without a page refresh.

1. Describe the event payload in the [broadcast-events.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/schemas/ws/broadcast-events.ts) registry — without it `tsc` will not accept the event name:

    ```ts
    export const BroadcastEventSchemas = {
        // ...
        note_created: type({ note: NoteSchema }),
    } as const
    ```

1. In the service, after a successful creation, call `broadcastService`:

    ```ts
    import { broadcastService } from '#app/realtime/broadcast-service.js'

    const note = noteTransformer.serialize(createdResult.value)
    broadcastService.broadcastMessageToUser(String(userId), 'note_created', { note })
    ```

1. Every WebSocket connection of this user receives the message (captured from a real connection):

    ```json
    {
        "event": "broadcast:note_created",
        "status": 200,
        "payload": {
            "note": {
                "id": "4",
                "title": "New",
                "body": null,
                "created_at": "2026-10-25T17:26:14.928+02:00"
            }
        }
    }
    ```

1. On the frontend, add a payload guard in [ws-payload-guards.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/ws-payload-guards.ts) and put it in `broadcastGuards` under the event's name. The registry is typed `satisfies BroadcastGuards`, so an event of `BroadcastEventSchemas` without a guard does not compile ([ADR 0006](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0006-websocket-contracts.md)). [useBroadcastHandler.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/composables/useBroadcastHandler.ts) passes the event to the event bus under the same name with the payload of its contract (`BroadcastContracts` from `shared/contracts`); subscribe with `useEventBus().on('note_created', …)`. The parity test `ws-payload-guards.spec.ts` checks the guard against the registry schema.

::: warning Service tests
`broadcast-service.ts` imports the server, and the server requires `APP_KEY` at startup. Without a mock, a service unit test will fail with `APP_KEY must be set...`. Add this to the test:

<!-- snippet: packages/backend/src/app/realtime/user-event-bus.spec.ts -->

```ts
vi.mock('#app/realtime/broadcast-service.js', () => ({
    broadcastService: { broadcastMessageToUser: vi.fn() },
}))
```

:::

Besides targeted events there are channels (`broadcastMessageToChannel`), such as the admin channel with the list of online users. Requests from the client to the server go through WS routes. All of this is described below.

## Connecting

### Getting a token over HTTP

A browser `WebSocket` cannot pass a cookie session as an authorization header, so the client first obtains a short-lived WS token:

1. `GET /<pathPrefix>/main/update-ws-token` (an `authenticatedGroup` with the prefix `main`: `session_web` + `csrf_guard`, then `auth_guard`) — [features/main/routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/main/routes.ts).
2. `MainController.updateWsToken` → `mainService.updateWsToken` ([main-controller.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/main/main-controller.ts), [main-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/main/main-service.ts)) returns `{ wsUrl, wsToken }`.
3. [generate-ws-token-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/generate-ws-token-service.ts) generates a 16-character key and writes `auth:ws:<token>` to Redis with a 60 s TTL and the data `{ sessionId, userId, userToken }`.
4. `wsUrl` is built by [config/ws-url.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/ws-url.ts) (through `getWsUrl` of [get-ws-url-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/realtime/get-ws-url-service.ts); the CSP takes the same function): `wss://` in [production-like mode](/en/backend/configuration#production-like-mode) (`isProductionLike`: `APP_IS_PRODUCTION`, or without it `APP_ENV`/`NODE_ENV` set to `production`/`prod`), otherwise `ws://`, then `<domain>/<pathPrefix>/websocket`.

### Upgrade

`handleUpgrade` in [ws-handlers.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/network/ws-handlers.ts) first checks the per-IP upgrade limit ([upgrade-rate-limit.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/rate-limit/upgrade-rate-limit.ts), by default 120 per minute in process memory and 60 in the shared Redis counter, see [below](#limits-and-security)): exceeding it gives `429` with `Retry-After`, and a counter failure gives `503`. It then parses `Sec-WebSocket-Protocol` by comma: the first element is the token, the second is the application type (`app-web` → `web`, `app-pwa` → `pwa`, anything else → `web` with a warning). The token is checked by format (`accessTokenLength` = 16, only `[a-zA-Z0-9]`), otherwise `401 Invalid token format`. Next the `onUpgrade` hook is called, that is `wsSessionAuth.verifyUpgradeToken` from [ws-session-auth.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/realtime/ws-session-auth.ts), and the server returns the token itself to the client as the selected subprotocol. If the main Redis client is unavailable, the upgrade is rejected **before** `res.upgrade` with a `503 Service Unavailable` response with `Retry-After: 1` (no `4001`); after the first unavailable command, the second one (the session `get`) is not executed.

<!-- snippet: packages/backend/src/vendor/utils/network/ws-handlers.ts -->

```ts
const token = protocols[0] ?? ''
const appType = normalizeAppTypeProtocol(protocols[1] ?? '')
```

If `verifyUpgradeToken` did not find a live session for a token of the correct format, the upgrade is rejected **before** `res.upgrade` with a `401 Session expired` response: the connection does not open. The browser sees this as a failed handshake (close `1006`), and the client refreshes the token over HTTP (see below). If the data exists, the client receives `service:connection_established` with `socket_id` (the connection UUID) and `activity_timeout: 30`.

The token is **single-use**: `verifyUpgradeToken` reads `auth:ws:<token>` with `GETDEL`, so the record leaves Redis in the same step that reads it. A second upgrade with the same token gets `401`, and of two simultaneous upgrades with one token exactly one opens. The token is consumed whatever the answer (including `503` when the DB did not respond): after a failed handshake the client takes a new one through `update-ws-token`. From then on `sessionId` and `userToken` live only in the connection's `userData`, so a message or a heartbeat costs no Redis command for the token, and there is nothing to revoke on close. `closeAllWs` (graceful shutdown) closes every connection with code `4201`. After `closeAllWs` the server no longer upgrades: an upgrade that was still waiting for token verification gets `503 Server is shutting down`.

## Server structure

| Module                                                                                                                                                     | Role                                                                                                                                 |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| [vendor/start/server.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/server.ts)                                 | `configureWebsockets`: registers `server.ws(...)`, uWS options, `broadcastToChannel` (`server.publish`)                              |
| [vendor/utils/network/ws-handlers.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/network/ws-handlers.ts)       | transport: `handleUpgrade`, `onOpen`, `onMessage`, `onClose`, `closeAllWs`; the `WsAppHooks` application hooks and message validator |
| [app/start/index.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/start/index.ts)                                         | glues vendor and app: `registerWsMessageValidator` and `registerWsAppHooks`                                                          |
| [app/realtime/ws-session-auth.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/realtime/ws-session-auth.ts)               | checks the WS token at upgrade: one `GETDEL` reads and deletes it, then the session lookup                                           |
| [app/realtime/ws-coordinator.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/realtime/ws-coordinator.ts)                 | `handleConnected` / `handleDisconnected`: user role, registry, `userOnlineService`, presence                                         |
| [app/realtime/ws-connection-registry.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/realtime/ws-connection-registry.ts) | in-memory connection registry                                                                                                        |
| [vendor/routing/ws-api-dispatcher.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/ws-api-dispatcher.ts)       | routes messages to a handler                                                                                                         |

Hook wiring in [app/start/index.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/start/index.ts):

<!-- snippet: packages/backend/src/app/start/index.ts -->

```ts
registerWsAppHooks({
    onUpgrade: (token) => wsSessionAuth.verifyUpgradeToken(token),
    onConnected: (ws, userData) => websocketCoordinator.handleConnected(ws, userData),
    onDisconnected: (ws, userData, code) =>
        websocketCoordinator.handleDisconnected(ws, userData, code),
})
```

### What is tracked

- **Transport** (`ws-handlers.ts`): a `Set<MyWebSocket>` of all open sockets — only for `closeAllWs` on shutdown.
- **Registry** (`ws-connection-registry.ts`): `Map<userId, { ip, userAgent, appType, connections: Map<uuid, { ws, ip, userAgent, appType }> }>`. Each connection stores its own `ip`, `userAgent` and `appType`, so the summaries (`appType`, `getOnlineUserMeta`) never read `ws.getUserData()` of a stored socket: on a closed socket uWS throws `Invalid access of closed uWS.WebSocket`. One user can have several connections (tabs, PWA); `appType` becomes `pwa` if at least one connection is a PWA. `registerConnection` returns `true` for the first connection, `unregisterConnection` returns `true` for the last one. There are also `isUserOnline`, `findOnlineUsers`, `forEachConnection`, `getConnection`, `getOnlineUsers`, `getOnlineUserMeta`.
- **Channels**: uWS pub/sub is used (`ws.subscribe` / `server.publish`). The code has one channel — `admin` ([admin-ws-channel-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/realtime/admin-ws-channel-service.ts)); only a connection whose role has the `users.read` permission and whose channel is not paused can subscribe, and the subscriber counter is kept in memory. The connection role is read from the DB on open; how it then follows `users.role` is described in [Role sync](#role-sync).
- **Online history in the DB**: `userOnlineService.trackConnected/trackDisconnected` are called from the coordinator without `await` (errors are only logged). Disconnect waits until the connection row has been written: otherwise the `UPDATE` of a connection that closed before the `INSERT` committed found no row, and the row stayed open forever. A connection whose row was not written (a DB failure, or the socket closed while the role was being read) writes no disconnect row.

In `handleDisconnected` the connection is removed from the registry **synchronously, before any `await`**, so that broadcast loops do not touch an already closed uWS socket.

A socket is dead from the moment uWS calls the `close` handler: after that any access to it throws. There is no separate heartbeat for detection: a half-dead connection is closed by `idleTimeout`, and then `close` fires too. So `onClose`, before the first `await`:

1. reads `userData` and sets `userData.closed = true`;
2. removes the socket from `wsStorage`;
3. starts `onDisconnected`, whose synchronous part removes the connection from the registry;
4. only then waits for `onDisconnected` to finish.

After `await findRole(...)`, `handleConnected` checks `userData.closed`. A socket closed while the role was being read does not get into the registry: its `close` has already run and will not be called again. If `onConnected` fails (for example, a DB error while reading the role), the connection is closed with code `1011`: the client has already received `connection_established`, but outside the registry it gets no broadcasts, and push would behave as if the user were offline. The client reconnects on any code outside 4000–4099 and registers again. Likewise, the message handler's response (`sendJson`) checks `userData.closed`: if the client left while the handler was working (an AI reply, a slow query), nothing is sent and nothing is logged as an error. The same applies to the `4001` close when the session was not found after the `await` of the session lookup. The `admin_user_online_upsert` event is sent only if the user is still in the registry: its snapshot is read from the DB, and a disconnect in the meantime has already sent `remove`, so a late upsert would leave a "ghost" in the admin list. The `user_online` row is closed (`UPDATE` by socket uuid) only after the connection `INSERT` has finished, and regardless of its outcome: a failed `INSERT` might have committed (a timeout or a dropped connection after `COMMIT`), so without the `UPDATE` the row would stay open. If the row truly does not exist, the `UPDATE` finds nothing and writes a `warn`.

All these structures live in the memory of a single process: with several instances, the registry, channels and presence are not shared.

## Message protocol

The client sends text JSON (a binary frame closes the connection with code `1003` and one `warn` line). The shape is checked by [ws-message-validator.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/validation/ws-message-validator.ts) (ArkType via the `defaultValidator` adapter):

<!-- snippet: packages/backend/src/vendor/validation/ws-message-validator.ts -->

```ts
const WsMessageSchema = type({
    payload: 'Record<string, unknown> | null',
    event: 'string',
    // The request id the reply echoes (ADR 0006): the client's, opaque to the server.
    'id?': '0 < string <= 64',
    timestamp: 'number',
}) as unknown as Type<WsMessage>
```

An example request from the client:

```json
{
    "event": "api/support/support_chat",
    "id": "3f2c9a4e-…",
    "timestamp": 1760000000000,
    "payload": { "message": "..." }
}
```

`id` is the client's id of the request (a non-empty string of up to 64 characters; the clients use `crypto.randomUUID()`). The server does not interpret it, it only echoes it in **every** reply to that request: success, validation failure, `not_found`, rate limit, `service_unavailable`, an exception ([ADR 0006](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0006-websocket-contracts.md)). The client waits for the reply by that `id`, so several requests of one event can be in flight at once. A message without an `id` is accepted too (manual requests in the playground), and then the reply has none either.

The response (`WsResponseData`) repeats the request's `event`, `id` and `timestamp`:

```json
{
    "event": "api/support/support_chat",
    "id": "3f2c9a4e-…",
    "timestamp": 1760000000000,
    "status": "200",
    "error": null,
    "data": { "status": "ok" }
}
```

There are two kinds of errors:

- **Transport error** — the dispatcher did not reach the handler's response or rejected it (route not found, invalid payload, rate limit, exception, response validation, Redis): `status: "error"`, `data: null`, and `error` is an envelope `{ code, message, reason?, details? }`. The envelope is built by [ws-error-envelope.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/network/ws-error-envelope.ts); `setWsError` sets all three fields together, so data the handler managed to write before an exception does not reach the client.
- **Business error** — the handler or middleware returned an error as a result (`appErrorToPayload`, for example `ws_can:<permission>`): it lies in `data` as `{ status: "error", code, message, reason? }`, with `error: null`. Such a response is described by the route's `ResponseSchema` (a union with `CanonicalErrorResponseSchema`), as in HTTP.

The response starts with `data: null`: if a middleware stopped the request and wrote nothing, the client gets `null`.

### Envelope type

The envelope is described once, in [`shared/src/ws-client/envelope.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/ws-client/envelope.ts), and the server and the app both use it:

| Type                           | Direction       | Fields                                                                                                                                                              |
| ------------------------------ | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `WsRequestEnvelope<Payload>`   | client → server | `event`, `id?`, `timestamp`, `payload`; `WsMessage` on the server                                                                                                   |
| `WsReplyEnvelope<Data>`        | server → client | `event`, `id?`, `status` (`WsReplyStatus`: the HTTP status as a string, or `'error'`), `timestamp`, `data`, `error` (`WsErrorBody`); `WsResponseData` on the server |
| `WsBroadcastEnvelope<Payload>` | server → client | `event` (`broadcast:<event>`), `status` (a number), `payload`; no `id` and no `timestamp`                                                                           |
| `WsConnectionEstablishedData`  | server → client | the `data` of `service:connection_established`: `socket_id`, `activity_timeout`                                                                                     |

Service events come in the reply envelope. `isWsBroadcast(message)` tells a broadcast from a reply; the types of a request's `payload` and a reply's `data` come from the WS contract of the event, and a broadcast's `payload` from `BroadcastContracts`.

### Dispatcher

[ws-api-dispatcher.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/ws-api-dispatcher.ts):

1. The route name is the part of `event` up to the first `:`; it is looked up by an **exact match** in `wsRoutesByUrl` ([router.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/router.ts), `createWsRoutesByUrl`). The keys are the full URL with `pathPrefix`, group and `url`, for example `api/support/support_chat`.
2. `checkRateLimitWs` ([ws-rate-limit.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/rate-limit/ws-rate-limit.ts)) — the route or group limit, keyed by user + URL.
3. `validateRoutePayload`, if the route has a `validator`; the payload is frozen (`Object.freeze`).
4. `createWsContext` → the route middleware (if any) → `handler(context)`; the result is put into `responseData.data`.

| Situation                              | `error.code`                                                                                                                   |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| message is not JSON                    | `bad_request` ("Malformed json body"), `event: ""`, `warn` log                                                                 |
| invalid message shape or payload       | `validation_failed` (`details.kind: "validation"`), `event` and `timestamp` from the request if they are a string and a number |
| route not found                        | `not_found` ("Route not found")                                                                                                |
| limit exceeded                         | `rate_limited` (`reason: rate_limit_exceeded`)                                                                                 |
| connection budget exceeded             | `rate_limited` with the request's `event` (empty when the message is not JSON); close `4029` when it goes on                   |
| `RedisUnavailableError` in the handler | `service_unavailable`                                                                                                          |
| other exception in the handler         | `internal_error`                                                                                                               |
| session gone (already open connection) | `service:error` `unauthorized` + close `4001`                                                                                  |
| Redis unavailable                      | `service_unavailable`, the connection is not closed                                                                            |

### Connection message budget

The route limit is checked in the dispatcher, that is after a valid message has already cost a session read: a Redis command and a PostgreSQL query. An event no route answers never reaches the session read: `onMessage` answers `not_found` from memory, so it costs only a place in the connection's budget. So the first thing `onMessage` does is check the connection's budget ([ws-message-budget.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/rate-limit/ws-message-budget.ts)). The budget state lives in the connection's `userData`: no Redis, in process memory, gone with the socket.

| What is counted                                   | Limit                                       | Over the limit                                      |
| ------------------------------------------------- | ------------------------------------------- | --------------------------------------------------- |
| text messages other than `ping`, per minute       | `WS_MESSAGES_PER_MINUTE` (120 by default)   | a `rate_limited` reply; the session is not checked  |
| handlers of one connection that have not finished | `WS_MAX_CONCURRENT_HANDLERS` (8 by default) | the same, until one of the handlers ends            |
| `ping` per minute                                 | 60 (the client sends one every 10 s)        | `pong` is sent; a lasting excess closes with `4029` |

The connection is closed with code `4029` when more messages were refused within one minute than the budget itself (that is, more than twice the budget was sent), or when the budget is exceeded for the third minute in a row. The code is in the `4000–4099` range, so the client does not reconnect. `ping` and invalid JSON never reach the session check.

The WS route map has no prototype, and the dispatcher looks up own properties only: the event `constructor` or `toString` is `not_found`, not a route.

Exceptions in the dispatcher and `onMessage` are classified by the same [`classifyError`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/network/errors/classify-error.ts) as the HTTP `handleError` (see [Error handling](/en/backend/request-lifecycle#error-handling-handleerror)): the same `code`, `message`, `details` and log levels. Business errors returned by a controller still go into `data`.

Before the dispatcher, `onMessage` checks the session via `wsSessionHandler` ([session-handler.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/session/session-handler.ts)) on every message for a known route: after the envelope format check and the route lookup, but before the route limit and payload validation; heartbeats and unknown events do not read it. The check answers only a verdict (`ok` / `missing` / `unavailable`), and the session does not get into the `WsContext`. A logout over HTTP on the same instance breaks the sockets of that session at once, with code `4001` ([ws-session-revocation.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/ws-session-revocation.ts)); the check on a message catches a session removed otherwise (another instance, the TTL, a deleted record) no later than the next message.

If the main Redis client is unavailable (a session read gave `RedisUnavailableError`), the connection is **not closed**, and the response to this message is an error with the original `event` and `id`, in the same format as `rate_limited`:

```json
{
    "status": "error",
    "event": "api/<route>",
    "id": "3f2c9a4e-…",
    "error": {
        "code": "service_unavailable",
        "message": "Service temporarily unavailable. Try again later."
    },
    "data": null,
    "timestamp": 1730000000000
}
```

The frontend looks up the pending request by `id` ([ws-api-response.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/ws-api-response.ts)), so the matching Promise is rejected right away instead of waiting for the client timeout. After the first unavailable command the second one is not executed.

### WS routes

Each feature declares its WS routes in its own `ws-routes.ts`, [features/admin/ws-routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/admin/ws-routes.ts) (the `admin` channel) and [features/support/ws-routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/ws-routes.ts) (the support chat), through the contracts of [`shared/src/contracts/ws.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/contracts/ws.ts) (`adminWsContracts`, `supportWsContracts`) with the schemas next to the route; [app/http/ws-routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/ws-routes.ts) only registers them. The controllers sit next to them in the features: [admin-ws-controller.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/admin/admin-ws-controller.ts), [support-ws-controller.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/support-ws-controller.ts). The `admin` channel itself (subscribers, revocation, pause) is WS infrastructure in [app/realtime/admin-ws-channel-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/realtime/admin-ws-channel-service.ts): the coordinator, the role sync and presence use it, so it stays outside the feature.

| Full event name (`event`)            | Controller                                 | Purpose                                                                                                                                                            | Group limit |
| ------------------------------------ | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------- |
| `api/admin/subscribe_online_users`   | `AdminWsController.subscribeOnlineUsers`   | subscribe the connection to the `admin` channel; group with `ws_can:users.read` (no permission or a paused channel → `status "403"`, `forbidden`, `Access denied`) | 120 / 60 s  |
| `api/admin/unsubscribe_online_users` | `AdminWsController.unsubscribeOnlineUsers` | unsubscribe the connection from `admin`; a separate group with no permission: any connection may leave the channel, idempotent                                     | 120 / 60 s  |
| `api/support/support_open_chat`      | `SupportWsController.openChat`             | open the support chat, start the greeting                                                                                                                          | 60 / 60 s   |
| `api/support/support_chat`           | `SupportWsController.chat`                 | send a message to the support agent                                                                                                                                | 60 / 60 s   |

The support controllers ([support-ws-controller.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/support-ws-controller.ts)) respond with `{ status: 'ok' }` only after the message is **admitted** (a per-user limit, an "one reply at a time" lock; a refusal is a `status: "429"` response with `reason` `support_rate_limited` or `support_busy`, see [Message admission](/en/backend/ai#message-admission)). They start the agent's reply itself without `await` and deliver it via push events; a failure after admission arrives as `support_chat_error` with a `code`.

## Push from server to client

All push messages are built by `makeBroadcastJson` ([json-handlers.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/helpers/json-handlers.ts)): `{ event: "broadcast:<event>", status: 200, payload }`. The API is [broadcast-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/realtime/broadcast-service.ts):

- `broadcastMessageToUser(userId, …)` — to all of the user's connections (via the registry);
- `broadcastMessageToUserExcept(userId, excludeUuid, …)` — to all except one;
- `broadcastMessageToUserConnection(userId, uuid, …)` — to a specific connection;
- `broadcastMessageToChannel(channel: WsChannel, …)` → `broadcastToChannel` in `server.ts` (`isWsChannel`, then `server.publish`).

### Event contract

Every event has a payload schema in the `BroadcastEventSchemas` registry ([broadcast-events.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/schemas/ws/broadcast-events.ts)). The `broadcastService` methods accept `event` and `payload` as a `BroadcastMessage` pair — a union of tuples `[event, BroadcastPayload<event>]` over all registry keys. So `tsc` will reject a non-existent event or another event's payload, even if `event` is not a literal: a union of names together with a union of payloads is not a pair. Pass the wrapper on as `...message: BroadcastMessage`, not as separate `event` / `payload`.

At runtime every event goes **once**, before serialization and before the loop over connections, through the same check as route responses (`createResponseCheck`, the `RESPONSE_VALIDATION_CONTRACT` mode, see [Response validation](/en/backend/response-validation#broadcast)):

| Payload            | `strict`              | `log`                                |
| ------------------ | --------------------- | ------------------------------------ |
| matches the schema | sent                  | sent                                 |
| has extra keys     | **not sent**, `error` | sent without them, `warn` with paths |
| breaks the schema  | **not sent**, `error` | **not sent**, `error`                |

There is nobody to answer 500 to here, so an invalid event is only written to the log (`Broadcast event dropped: payload breaks its schema`) and the method returns `0` / `false`. The frontend checks the payload with its own guards without ArkType ([ws-payload-guards.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/ws-payload-guards.ts)): the `broadcastGuards` registry must have a guard for every event (`satisfies BroadcastGuards`), and their match with the registry schemas is verified by the parity test. An event its guard accepts goes to the event bus under its name, typed `BroadcastContracts[event]`; a refused one goes to `reportValidationFailure` and no further.

Events that are actually sent:

| Event                                                                                                                                   | From                                                                                                                                                                                | To                                                                                                                                                  |
| --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `broadcast:admin_user_online_upsert`                                                                                                    | [ws-presence-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/realtime/ws-presence-service.ts), the user's first connection                | the `admin` channel                                                                                                                                 |
| `broadcast:admin_user_online_remove`                                                                                                    | `ws-presence-service.ts`, the last connection closed                                                                                                                                | the `admin` channel                                                                                                                                 |
| `broadcast:support_chat_token`, `support_chat_complete`, `support_chat_error` (with the `clientMessageId` of the message it replies to) | [support-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/support-service.ts)                                             | the connection the request came from (fallback — all of the user's connections)                                                                     |
| `broadcast:user_profile_updated` (the `Profile` of the user)                                                                            | [account-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/account/account-service.ts), after a committed `PATCH /account/profile` | every connection of the user on every instance, the tab that changed it included, through the [user event bus](#events-to-a-user-on-every-instance) |
| `broadcast:access_changed` (`{ role }`)                                                                                                 | [ws-role-sync.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/realtime/ws-role-sync.ts), after a changed role was applied to the connection       | every connection of the user whose role changed ([Role sync](#role-sync))                                                                           |
| `broadcast:admin_channel_ready` (`{}`)                                                                                                  | `ws-role-sync.ts`, the first successful role read after the channel was paused                                                                                                      | a connection whose `admin` channel was paused and whose role still has `users.read`                                                                 |

Presence is published only if the `admin` channel has subscribers (`adminWsChannelService.hasSubscribers()`). Connection history from `user_online` (including IP and user agent) is served to the admin area over HTTP via `GET /api/admin/history-online` (`can:users.sensitive.read`, [features/admin/routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/admin/routes.ts)). Transport service events: `service:connection_established` (sent on open, before the app checks the session and role), `service:connection_ready` (sent by the coordinator right after `registerConnection`, from [ws-service-events.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/network/ws-service-events.ts); from then on events to the user reach this socket, so a client re-reads pushed state after it, never after the browser's `open`), `service:error`: the `WsServiceEvent` type in `shared/ws-client` (the heartbeat is not an event but the text `ping` / `pong`).

### Events to a user on every instance

`broadcastMessageToUser` reaches only the connections of its own process. An event every connection of a user must get, wherever it is held, goes through the user event bus ([user-event-bus.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/realtime/user-event-bus.ts)): `userEventBus.publishToUser(userId, event, payload)` first delivers the event to the connections of its own process through `broadcastMessageToUser` (which checks the payload as above), whatever Redis does, then publishes `{ v: 1, origin, userId, event, payload }` on the Redis channel `<REDIS_PREFIX>user-events`. Every instance subscribes to it at startup (a connection of its own, which waits for Redis and subscribes again after a reconnect) and hands the events of the other instances to its local `broadcastMessageToUser`; its own echo carries its `origin` (a random id per process) and is skipped. So a connection of the publishing instance gets the event exactly once, also while SUBSCRIBE is still pending. The channel carries the key prefix because pub/sub ignores `keyPrefix`: deployments or test runs sharing a Redis with different prefixes do not see each other's events.

- Only the events listed in `BUS_EVENTS` go on the bus (now `user_profile_updated`, `user_sessions_changed`, `notifications_changed` and `notification_preferences_changed`); a message of another event, another version or a malformed one is dropped and logged.
- When the publish fails (Redis down) or the bus is not started (a script, a test), the event reaches the connections of this process only.
- Delivery to other instances is best effort and not replayed: a client reads the state it shows after `service:connection_ready` of every connection, the first one included (the account profile: `GET /account/profile`).
- The subscription is stopped first in the graceful shutdown, before the scheduler and the server.

`user_sessions_changed` (no data) says the user's session list changed: a sign-in, a logout, a renewal, an ended session, "end all other sessions", and the first socket of a session opened or its last one closed (the coordinator watches the 0 ↔ 1 transitions per session id in the registry). The account page reads the first page of `GET /account/sessions` again on it and on every `service:connection_ready` ([Account → Live updates](/en/backend/account#live-updates)). Changes of `lastSeenAt` send none.

`notifications_changed` and `notification_preferences_changed` (no data) say the notifications changed (a new one, one read, all read) or the channel preferences did. The client reads the count, the open list or the preferences again, and also on every `service:connection_ready`, when the tab is shown again and when a list is opened ([Notification center → Real time](/en/backend/notifications#real-time)).

## Heartbeat, timeouts, client

uWS options in `configureWebsockets` ([server.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/server.ts)): `compression: 0` (disabled), `idleTimeout: 120` s, `maxPayloadLength: 1 MB`, `maxBackpressure: 64 KB`. If `ws.send` in `sendJson` returns `2` (the message was dropped because the buffer exceeded `maxBackpressure`), the server writes a `warn` `WebSocket message dropped by backpressure, closing the connection` and closes the connection with code `1013`: otherwise the client would wait for a response that will never come, and this way it reconnects. `0` (the message is only buffered) and `1` (sent) do not close the connection. Broadcast (`broadcast-service.ts`) reads the result the same way: `0` and `1` mean delivered, `2` means the event was lost, and the connection is closed with the same `1013` so that the client reconnects and re-reads the state. The exception is `support_chat_token`: a stream token is only a preview, and `support_chat_complete` carries the entire reply, so a lost token writes `debug` and does not close the connection. Otherwise the close would cancel the run (`onClose` aborts it), and the already paid-for reply would not be saved. If `support_chat_complete` itself is lost, the connection is closed with `1013`; by then the reply is already in the history, and the client reads it after reconnecting. The support stream goes to the connection that asked, as long as it is in the registry; to all of the user's tabs only when it is no longer there (closed, reconnected). A buffered send (`0`) counts as delivered, so tokens are not duplicated to all tabs. The uWS protocol-level ping/pong is not used explicitly: the client sends the text `ping`, the server replies `pong`, which resets the idle timer. `pong` is sent **without any Redis command**: the heartbeat confirms the transport, not Redis, and the WS token was consumed at upgrade, so there is nothing to extend ([`ws-handlers.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/network/ws-handlers.ts), `onMessage`). A slow or unavailable Redis does not close the connection through the client's pong timeout.

The frontend client is the singleton composable [useWebSocketConnection.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/composables/useWebSocketConnection.ts) on top of `useWebSocket` from `@vueuse/core`:

- `protocols` — an array `[wsToken, 'app-web']`, mutated before reconnecting;
- heartbeat from [websocket-heartbeat.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/websocket-heartbeat.ts): `ping` every 10 s, close if no `pong` arrives within 5 s. The scheduler is created with `immediate: false` — after the fix "don't start the heartbeat interval before the socket connects", the interval is started by `useWebSocket` itself on connect, not from module load (otherwise the pong timeout could close the socket during the handshake);
- `websocketApi(route, payload)` (only `callWs` calls it; ESLint forbids string calls outside the client) sends `event` in the format `<prefix>/<route>` ([`ws-event.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/ws-event.ts): `prefix` is `VITE_API_PATH_PREFIX`, which the Vite config takes from the backend `API_PATH_PREFIX`, `api` by default, slashes at the edges are trimmed) adds a new `id` to the request and waits for the reply with that `id` for up to 10 s; requests of one event do not wait for each other;
- messages are routed by prefix: `broadcast:` → [useBroadcastHandler.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/composables/useBroadcastHandler.ts), `service:` → service handlers, a reply with the `id` of a pending request → that request resolves.

Reconnecting (vueuse's built-in `autoReconnect` is commented out, the logic is custom in `handleWebSocketClose`):

The decision is made by the pure function [`resolveWebSocketCloseAction`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/websocket-close.ts) (covered by tests):

- a socket the client closed itself (a sign-out through `websocketClose()`, or a socket replaced in `websocketOpen()` when the token is refreshed over a live connection) → the `close` event is ignored, whatever the code. vueuse reports the close of every socket, also when another one is current by then; such a socket is marked at the moment it is closed and its requests are rejected then, so the late event touches neither the requests of the new socket nor the reconnect timer. A close by the heartbeat (no `pong`) is not one of these — it is a lost connection;
- code `4001` → `unauthorized()`: a new `mainApi.updateWsToken()` and `websocketOpen(wsUrl, wsToken)`; if HTTP also says "not authenticated" — the `unauthorized` event on the event bus and a close; other errors — retry after 5 s;
- `1006` when the connection never opened (the server rejected the upgrade with `401` or is unavailable) → also `unauthorized()`: the first time immediately, subsequent ones in a row after 5 s, so that an unavailable WS endpoint with a working HTTP does not cause a fast loop of token refreshes;
- codes `4000–4099` (except `4001`) → no reconnect; `4029` belongs here (the connection went over its [message budget](#connection-message-budget));
- other codes (including `4201` on server shutdown) → after 5 s the client takes a new token (`update-ws-token`) and opens a connection with it: the token of the previous connection has been consumed.

::: tip Non-standard `API_PATH_PREFIX`
WS route keys on the server are `<API_PATH_PREFIX>/<route>`. The frontend takes the same prefix: the Vite config reads `API_PATH_PREFIX` from the shell or `packages/backend/.env` and compiles it in as `VITE_API_PATH_PREFIX` ([one source](/en/backend/configuration#one-source-for-the-api-address-and-prefix)), so it produces the same events; with a different prefix the server responds `not_found`. The same prefix also sets the frontend's HTTP paths ([api-path.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/api-path.ts): `/<prefix>/<route>`), the Vite dev proxy ([vite.config.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/vite.config.ts): `/<prefix>`, including `/<prefix>/websocket`) and the prefix whose requests the service worker never caches ([service-worker.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/service-worker.ts)). So for a non-standard prefix it is enough to change the backend's `API_PATH_PREFIX` and restart or rebuild the frontend.
:::

## Limits and security

- **Message size**: `maxPayloadLength` of 1 MB at the uWS level; there is no separate setting for WS (see [Request lifecycle](/en/backend/request-lifecycle)).
- **Message rate limit**: per-route/per-group via `checkRateLimitWs`, with the counter in process memory (the connection lives on a single instance), keyed by user + route URL — by user, not by connection or IP: the budget is not multiplied by new connections or addresses, and users behind one NAT do not share it. A group limit applies to each route of the group separately, not to the whole group together. If the check fails, the request is denied (`allowed: false`, `retryAfter: 1`).
- **Route authorization**: all WS routes require a valid session (checked in `onMessage`); revoking a session (a logout, "log out everywhere", a password change or reset, ADR 0002) **closes** the open connections of that session with code `4001` (see [Revoking a session](#revoking-a-session)), while new connections are rejected by the check during upgrade; the permission for the `admin/*` routes is checked by `ws_can:<permission>`, and for the channel by the channel service, both by the connection's role (see [Role sync](#role-sync)). More details — [Authentication](/en/backend/auth#websocket-authorization).

- **Limit of simultaneous connections** ([ws-connection-limit.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/rate-limit/ws-connection-limit.ts)): at most `WS_MAX_CONNECTIONS_PER_USER` (10 by default) open connections per user and `WS_MAX_CONNECTIONS_PER_IP` (50 by default) per IP address; `0` switches a limit off. The check and taking the place are one synchronous step right before `res.upgrade`, so parallel upgrades cannot take the last place together; `onClose` gives the place back. An extra upgrade gets `429` with `Retry-After: 5` (the browser sees a failed handshake, the client retries with a new token at most once per 5 s). Without this limit the message budget, which is counted per connection, was multiplied by the number of sockets of one account. The counters live in process memory: with several instances the limit applies to each one. The IP limit counts everyone behind one NAT — raise it for an office or a campus; behind a reverse proxy without a correct `TRUST_PROXY` all clients have the proxy's address and share these 50 connections ([Security](/en/backend/security)).
- **Upgrade rate limit, two levels**, both per IP and independent of HTTP L1: level 1 in process memory (`WS_UPGRADE_RATE_LIMIT_*`, 120/min) cuts off floods before any I/O; level 2 in Redis (`WS_UPGRADE_SHARED_RATE_LIMIT_*`, 60/min) is a shared budget for all instances. Both are checked before the token format and the session lookup, so invalid tokens spend the budget too. If Redis for limits is unavailable, level 2 is skipped and only level 1 applies. Regular HTTP requests to `/<pathPrefix>/websocket` are counted in HTTP L1. Details — [Rate limiting](/en/backend/security#rate-limiting).
- **`ping`/`pong`** (heartbeat) is handled in `onMessage` before the dispatcher and is not subject to the message rate limit.

Session tokens are masked in logs: `maskTokenForLogs` ([`mask-sensitive.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/helpers/mask-sensitive.ts)) leaves only the first 4 characters (`abcd…`). This is how the WS token is logged in `verifyUpgradeToken`, `userToken` in `wsSessionHandler` and `destroyAllSessions`, and `cookieUserToken` in `token-handler.ts`.

Channels are restricted by the `WS_CHANNELS` whitelist in [`shared/src/guards/ws-channels.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/guards/ws-channels.ts) (currently only `admin`). `broadcastToChannel` accepts the `WsChannel` type and additionally checks the value at runtime via `isWsChannel`: an unknown channel is not published, and the server writes a `warn` and returns `false`. A new channel is added to `WS_CHANNELS`. The guard has no dependencies, so it can also be imported on the frontend (`shared/guards`).

## Role sync

The connection role (`userData.role`) is read from the DB on open. A connection can live for days (the heartbeat keeps it open), so without sync a user whose role changed would keep the old one: they would receive the `admin` channel broadcasts and pass `ws_can:` with a role they no longer have. HTTP does not need this: `can:` reads the role from the DB on every request. [`ws-role-sync.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/realtime/ws-role-sync.ts) keeps the role of open connections in step with `users.role`, by two paths:

- **Signal.** After a committed role change ([`role-assignment-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/user/role-assignment-service.ts)), [`announceRoleChanged`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/realtime/role-change-announcer.ts) calls `userEventBus.notifyServer(userId, 'user_role_changed')`: this instance re-reads the role of the user's connections at once, the others when they receive the event through Redis ([`user-event-bus.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/realtime/user-event-bus.ts)). `user_role_changed` is a server bus event (`SERVER_BUS_EVENTS` in [`user-event-bus.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/realtime/user-event-bus.ts)): every instance handles it, it is never delivered to clients. The other server event is `session_auth_changed { sessionId }`: after a step-up ([two-step sign-in](/en/backend/mfa#step-up)) the other instances re-read the session's auth state from Redis and update it on its connections ([`ws-session-auth-sync.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/realtime/ws-session-auth-sync.ts)). The [`user:set-role`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/scripts/user-set-role.ts) CLI is not an instance (no connections, no subscriber), so after the commit it only publishes the event (`publishRemote`). Delivery is best effort: a lost signal is picked up by the periodic pass.
- **Periodic pass.** Once per `WS_ROLE_RECHECK_INTERVAL_MS` (30 s by default, see [Configuration](/en/backend/configuration)) an instance re-reads the role of every user with a connection on it, in batches of 1000 ids (`ROLE_SYNC_BATCH`), one query per batch. The query goes through the same bounded pool as the session check ([`session-check-db.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/session-check-db.ts)): the server cancels it after `SESSION_TOKEN_CHECK_TIMEOUT_MS`, and the driver releases the connection if the server does not respond at all. Passes run one at a time: a slow DB does not pile them up. The timer does not keep the process alive and stops on graceful shutdown.

A role that was read is applied like this:

- Every read gets a number when it starts; per user the number of the last settled read (successful or failed) is kept, and the outcome of an older read that settled later is dropped: an old success neither overwrites a newer role nor lifts the pause of a newer failure, and an old failure pauses nothing after a newer success.
- A read applies only to the connections registered when it started. A connection opened during the read already read its role at connect, and the older result does not overwrite it.
- The `user_role_changed` signal marks the user's connections still being opened. A marked connection reads its role again before it is registered, so it never registers with a role read before the change.
- A user that no longer exists gets the role `user`.
- A changed role is written to the connection first, then the connection is sent `access_changed { role }`: a request the client sends after the event is checked against the new role. The frontend applies it to the store and re-checks the current route ([`useAccessSync.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/composables/useAccessSync.ts)).
- A connection whose role lacks `users.read` leaves the `admin` channel. The connection itself is not closed.

**Read failure.** If the query fails (DB unavailable, timeout), the `admin` channel of those users' connections whose role has `users.read` is **paused**: the connection is unsubscribed from the channel and `adminChannelPaused = true`. While paused, [`ws_can:`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/ws-permission-guard.ts) and subscribing to the channel answer `403` (`Access denied`). The next successful read clears the pause and sends `admin_channel_ready` to the connections whose role still has `users.read`. The server never subscribes again by itself: the client, which knows whether the admin area is still open, subscribes ([`useAdminChannel.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/composables/useAdminChannel.ts)).

**Guarantee:** a new role applies to a connection after the next successful read. On the signal that is usually at once; otherwise after the next successful periodic pass. While the DB is available the expected delay is `WS_ROLE_RECHECK_INTERVAL_MS` plus the duration of the pass; while reads fail, the `admin` channel is paused rather than left with the old role.

**Apply failure.** A connection that closed during the pass is skipped silently (an expected race). Any other error is logged with `userId` and `socketUuid` (`error`) and does not stop the remaining connections.

## Revoking a session

A WS route message is checked against the session; a heartbeat (`ping`) is not. Without a separate mechanism, a connection that only pings would stay open after its session was revoked and would keep receiving broadcasts: the `admin` channel, support chat replies. So the server closes such connections itself ([`ws-session-revocation.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/ws-session-revocation.ts)):

- **At once, on the instance that handled the request.** The connection registry keeps, for every socket, the `sessionId` and the `users.session_token` it was opened with. A logout closes the sockets of that session; "log out everywhere", a password reset (email and phone) and an account claim close every socket of the user. A password change closes the sockets of every other session at once, and those of the session that changed the password only when it could not be renewed. After a renewal the client replaces its socket with the WS token of the new session, and the re-check closes what is left (another tab of the same session, say): its token is rotated. A close before the HTTP answer would make the client ask for a WS token with the old cookie, get `401` and sign out. The client gets `service:error` with `reason: session_expired` and close code `4001`.
- **While a connection is being opened.** Between the upgrade and the registration of a connection the server reads the user's role from the DB; with the same read it takes the current `users.session_token`. If the session was revoked in that interval (the token is no longer the same, or the user was deleted), the connection is closed with code `4001` and never enters the registry ([`ws-coordinator.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/realtime/ws-coordinator.ts)). Without this it would be registered after the others were closed and would wait for the periodic check. A sign-out of one session (`logout`) does not rotate the token, so at the same point the server checks two more things: whether the stored session of the connection is still in Redis, and whether a sign-out that happened while the connection was being opened marked it (the registry keeps a list of such connections, `beginConnecting` / `revokeConnecting`).
- **Periodically, on every instance.** Once per `WS_SESSION_RECHECK_INTERVAL_MS` (30 s by default, see [Configuration](/en/backend/configuration)) an instance reads, with **one query per 1000 users**, the current `users.session_token` of the owners of its connections and closes the connections whose token is no longer the same (or whose user was deleted). In the same pass it checks, with **one Redis request per 1000 sessions**, whether the stored session of each connection still exists, and closes the connections of those that do not: a `logout` of one session only deletes its record and does not change the token. A socket of a session that expired while it sent nothing but heartbeats is closed the same way. This closes the sockets held by an instance other than the one that revoked the session. The database query goes through the same bounded pool as the session check; when the database or Redis does not answer, the pass closes nothing and the next one tries again.

**Guarantee:** after a session is revoked, the connections opened from it are closed at once on the same instance, and no later than `WS_SESSION_RECHECK_INTERVAL_MS` plus the duration of one pass on the others.

Limits worth knowing:

- **A password change also closes the socket of the current tab.** Its token has just been rotated; the client reconnects with the WS token of the renewed session (the password change response returns it).
- **A logout of one session on another instance.** `logout` does not rotate `users.session_token`, so the token check does not see such a socket. The second part of the same periodic pass catches it: `sessionsExist` ([`redis-session-storage.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/session/redis-session-storage.ts)) sees that the session record is gone, and the socket closes within `WS_SESSION_RECHECK_INTERVAL_MS`, even when the client only pings. If the client sends a message before that pass, the message closes it (`closeExpiredSession`).
- **The DB is unavailable.** The pass throws (the error is logged), nothing is closed, the next pass tries again.
- **A failed close.** A connection that has already closed is skipped silently. Any other error is logged with `userId` and `socketUuid`, counted in `failed`, and does not stop the rest; the next pass tries again.
- **Background timer.** One pass at a time; the timer does not keep the process alive and stops on graceful shutdown.

## Sequence diagram

```mermaid
sequenceDiagram
  participant C as "Client (useWebSocketConnection)"
  participant H as "HTTP /main/update-ws-token"
  participant R as Redis
  participant W as "ws-handlers"
  participant D as "ws-api-dispatcher"
  participant S as "Service / broadcastService"
  C->>H: GET (session cookie)
  H->>R: SETEX auth:ws:token 60
  H-->>C: wsUrl, wsToken
  C->>W: Upgrade, Sec-WebSocket-Protocol: token, app-web
  W->>R: GETDEL auth:ws:token, GET session
  W-->>C: service:connection_established
  W->>R: session and role check, then registerConnection
  W-->>C: service:connection_ready
  C->>W: event api/support/support_chat
  W->>R: session check
  W->>D: message
  D->>S: handler(context)
  D-->>C: response with the same event
  S-->>C: broadcast:support_chat_token
```

## How to add a WS route

Every WS route is declared through a **contract** ([ADR 0006](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0006-websocket-contracts.md)), the same as HTTP routes ([Routing](/en/backend/routing#http-routes-defineroute)).

1. Describe the payload and response schema in `packages/shared` (like `SupportChatInputSchema` and `SupportChatResponseSchema`).
2. Add a contract in [`shared/src/contracts/ws.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/contracts/ws.ts): `wsContract<Payload, Response>()('/<group>/<route>')`. The path is the event without the API prefix; a route without a payload is `wsContract<undefined, Response>()`.

<!-- snippet: packages/shared/src/contracts/ws.ts -->

```ts
export const supportWsContracts = {
    chat: wsContract<typeof SupportChatInputSchema.inferIn, SupportChatResponse>()(
        '/support/support_chat',
    ),
} as const
```

3. Add a method to the WS controller of the feature (`app/features/<name>/<name>-ws-controller.ts`, an object of arrow functions, no `.bind`). It receives `WsContext<Payload>`; take the payload via `getTypedPayload(context)`, the user from `context.userData`, the socket from `context.ws`. Convert service errors via `appErrorToPayload`. Annotate the result type with the response type from `shared` (`Promise<SupportChatResponse>`): `defineWsRoute` checks it against the response schema ([Handler response type](/en/backend/routing#handler-response-type)). All context fields are described in [WsContext in detail](/en/backend/controllers#wscontext-in-detail).
4. Declare the route in the feature's `ws-routes.ts` (`export const <name>WsRoutes: WsRouteList`) in the group whose prefix starts the contract's path (otherwise the server does not start), with the group's `rateLimit`; a protected route gets `middlewares: ['ws_can:<permission>']`. `defineWsRoute` from `#app/http/contract-route.js` takes the event from the contract and the schemas from `schemas` next to it: the input of the `body` schema must equal the contract's payload type, the success branches of `response` its response type (`EntryCheck`, as for HTTP), or `pnpm typecheck` fails. The handler gets the payload as the schema's output after parsing:

<!-- snippet: packages/backend/src/app/features/support/ws-routes.ts -->

```ts
defineWsRoute({
    contract: supportWsContracts.chat,
    schemas: { body: SupportChatInputSchema, response: SupportChatResponseSchema },
    handler: SupportWsController.chat,
    description: 'Send a message to the support agent',
}),
```

5. A new feature adds its `ws-routes.ts` to [`app/http/ws-routes.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/ws-routes.ts), a registration-only file (`layering.spec.ts` lets it import only the `ws-routes.ts` of a feature, and `http-routes.ts` only its `routes.ts`).

6. On the frontend, send the request through [`callWs`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/ws-client.ts): `await callWs(supportWsContracts.chat, payload)`. A wrong payload is a compile error; a string `websocketApi(...)` outside the client is forbidden by ESLint. For push, use `broadcastService` on the backend and a handler in `useBroadcastHandler.ts`.
7. For long-running operations, respond immediately and send the result as a push event to `userData.uuid`, as in the support controller.

A route without a contract (`defineRawWsRoute` from `vendor/routing/define-ws-route.ts`) is left only for the tests of the WS machinery: ESLint forbids importing it outside tests, and `route-contracts.spec.ts` fails if the WS table has a route without a contract, without schemas next to it or without a response schema, if a WS contract does not have exactly one route, or if two events coincide. There is no schema registry, for HTTP or WS.

For the general recipe for a feature, see [How to add a feature](/en/backend/adding-a-feature).
