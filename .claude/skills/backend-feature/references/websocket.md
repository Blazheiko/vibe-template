# WebSocket routes of a feature

Read when the feature needs WebSocket routes (Step 5 of the skill). Source of truth:
`documentation/en/backend/websocket.md` and ADR 0006 (`docs/adr/`); a WS route names its schemas
next to it, like an HTTP route.

- **Contract**: `packages/shared/src/contracts/ws.ts`,
  `wsContract<typeof XInputSchema.inferIn, XResponse>()('/<prefix>/<event>')` (no payload:
  `wsContract<undefined, XResponse>()`); event `api/<prefix>/<event>`.
- **Controller**: `app/features/<name>/<name>-ws-controller.ts`, an object of arrow functions
  (no `.bind`) taking `WsContext<Payload>`: payload via `getTypedPayload(context)`, the user from
  `context.userData` (`UserId.parse(userData?.userId)`, `null` → `appErrorToPayload(unauthorized())`),
  service errors via `mapWsControllerError` / `respondWs`. It calls its feature's services
  directly (`./<name>-service.js`); shared WS infrastructure (`app/realtime`: the coordinator,
  presence, the `admin` channel) stays where it is.
- **Routes**: `app/features/<name>/ws-routes.ts` exports `<name>WsRoutes: WsRouteList` with
  `defineWsRoute({ contract, schemas: { body?, response }, handler, description })` from
  `#app/http/contract-route.js`, in a group whose `prefix` starts the contract path, with a
  group `rateLimit`; a protected route gets `middlewares: ['ws_can:<permission>']` (and a row in
  `WS_ROUTE_PERMISSION` of `route-permissions.spec.ts` if it is under `admin`). `schemas` are
  checked against the contract (`EntryCheck`): wrong/missing/extra `body`, another `response`, a
  `query`, `any` all fail `pnpm typecheck`; the handler sees the body schema's output.
- **Registration**: add `...<name>WsRoutes` to `app/http/ws-routes.ts` (registration only;
  `layering.spec.ts` lets it import a feature's `ws-routes.ts` and nothing else of the feature).
- **Frontend**: `callWs(contract, payload)`; push events via `broadcastService` and a guard in
  `ws-payload-guards.ts`.
- Never `defineRawWsRoute` in app code (ESLint); `route-contracts.spec.ts` checks every WS
  contract has exactly one route with schemas next to it.
