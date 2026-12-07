# WebSocket Connection Composable

## Overview

`useWebSocketConnection` (`useWebSocketConnection.ts`) is a singleton composable for the app's single WebSocket connection. It takes no arguments: the state and the handlers are created once, when the module loads.

## A singleton through the JS module system

A module's code runs once, on its first import. Everything declared at module level (`wsUrl`, `status`, `apiResolve`, the VueUse `useWebSocket` instance) exists once, and `useWebSocketConnection()` only returns references to it. So every component that calls the composable sees the same connection and the same reactive values, and no manual `if (!instance)` is needed.

```
useWebSocketConnection.ts  (loaded once)
  const status = …, const wsUrl = …, useWebSocket(…)
  export const useWebSocketConnection = () => ({ statusWebSocket: status, … })
        ▲                                   ▲
   App.vue: websocketOpen(url, token)   any component: isConnected, sendMessage
```

A consequence: with HMR in dev mode the module can reload, and the state resets.

## Usage

### Opening the connection (App.vue)

Only `App.vue` opens the connection, after `main/init`, passing the URL and the WS token from the backend:

```typescript
const { websocketClose, websocketOpen } = useWebSocketConnection()

// data is the main/init response
websocketOpen(data.wsUrl as string, data.wsToken as string)
```

The token goes as the first value of `Sec-WebSocket-Protocol`, the app type (`app-web` / `app-pwa`) as the second. Another call with the same URL (for example, after a token refresh) reopens the connection.

### In any component

Components send WS requests through a contract: `callWs(contract, payload)` from `@/utils/ws-client`, with contracts from `shared/contracts` (ADR 0006). ESLint (`eslint.config.ts`) forbids calling `websocketApi` directly outside `ws-client.ts`, `useWebSocketConnection.ts` and tests.

```typescript
import { supportWsContracts, adminWsContracts } from 'shared/contracts'
import { callWs } from '@/utils/ws-client'

// The `api/support/support_open_chat` event, the reply is awaited for 10 s, as in SupportView.vue
const reply = await callWs(supportWsContracts.openChat, { language: supportLanguage() })

// A contract with no payload, as in AdminLayout.vue
await callWs(adminWsContracts.subscribeOnlineUsers)
```

`callWs` resolves with the reply, a business error included (`reply.data.status === 'error'`), and rejects only on a transport error (the connection is not open or was reset) or a timeout.

## API

Returned values:

| Name                                              | What it is                                                                                                                                                                                                      |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `statusWebSocket`                                 | the VueUse status: `'CONNECTING' \| 'OPEN' \| 'CLOSED'`                                                                                                                                                         |
| `isConnected` / `isConnecting` / `isDisconnected` | computed from `statusWebSocket`                                                                                                                                                                                 |
| `isInitialized`                                   | `true` after the connection opens / the `connection_established` event                                                                                                                                          |
| `hasOpenedInSession`                              | `true` after the socket first opens in this session, `false` after `websocketClose()` (sign-out) and on the next `websocketOpen()` after the socket stopped; the header shows "Offline" / "Reconnecting…" by it |
| `websocketOpen(url, token)`                       | open or reopen the connection                                                                                                                                                                                   |
| `websocketClose()`                                | close the connection and cancel pending API requests                                                                                                                                                            |
| `sendMessage(data: SendPayload)`                  | send the object as is (`event` is the full path, for example `api/support/support_open_chat`; `websocketApi` requests are `{ event, id, timestamp, payload }`); if the connection is not open, nothing is sent  |
| `websocketApi(route, payload?)`                   | the internal transport of `callWs`: a request with an `id`, the reply is matched by it; rejects on a timeout (10 s) or when the connection closes. Components use `callWs`                                      |

## Connection behaviour

- **Heartbeat:** `ping` every 10 s, `pong` awaited for 5 s (`utils/websocket-heartbeat.ts`).
- **Close with code 4001** (the token expired): a new token is requested (`mainApi.updateWsToken`) and the connection reopens; if the backend answers "unauthorized", the `unauthorized` event goes to `eventBus` and the connection closes; on another error it retries in 5 s.
- **Codes 4000–4099** (except 4001): no reconnect, the connection closes.
- **Other codes:** reconnect in 5 s. The built-in VueUse `autoReconnect` is not used.
- On any close, pending `websocketApi` requests are rejected.

## Broadcast events

`useBroadcastHandler.ts` parses incoming broadcast messages, checks the payload shape and forwards them to `eventBus`:

- `support_chat_token`, `support_chat_complete`, `support_chat_error`: the streamed Support AI reply;
- `admin_user_online_upsert`, `admin_user_online_remove`: the online status of users in the admin panel.

Service events (`connection_established`, `connection_ready`, `connection_closed`, `pong`) are handled inside the composable. The server sends `connection_ready` (feat-232) after it registers the socket; on it the composable emits `ws_ready` on the event bus, and the profile is reloaded.

## Other composables

| File                         | Purpose                                                                                                               |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `useBroadcastHandler.ts`     | parsing WebSocket broadcast events (see above)                                                                        |
| `useLocale.ts`               | the browser language: the initial locale and the Support reply language                                               |
| `useAdminUserDetailModal.ts` | the "user details" modal in the admin panel: loads on `openUserModal(userId)`, resets on `closeModal()`               |
| `useAuthRequest.ts`          | wraps an auth form request: a loading flag, "server error" on an exception, `failureMessage` for an error reply       |
| `useCompleteSignIn.ts`       | after sign-in/sign-up: store the user, go to `?redirect=` (or the account), then `init_app`                           |
| `useModalDialog.ts`          | modal keyboard handling: focus moves inside, Tab stays within the panel, Escape closes, focus returns                 |
| `useOAuthProviders.ts`       | the OAuth provider list from the backend, loaded once per page                                                        |
| `useAuthMethods.ts`          | the phone capabilities from the backend (`GET /auth/methods`), closed until the reply, timeout and retries (feat-351) |
| `useRegisterPhone.ts`        | phone sign-up: a code, then account creation; partial success and late replies (feat-352)                             |
| `usePwaInstallButton.ts`     | the "Install App" menu item: the browser's install prompt or Safari instructions (`AppleInstallDialog`, feat-292)     |
| `useSessionLifecycle.ts`     | reacting to the end of a session (`redirectToLogin`)                                                                  |
