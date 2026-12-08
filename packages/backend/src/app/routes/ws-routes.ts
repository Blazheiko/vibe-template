import { adminWsRoutes } from '#app/features/admin/ws-routes.js'
import { supportWsRoutes } from '#app/features/support/ws-routes.js'
import type { WsRouteList } from '#app/routing/contract-types.js'

// The WS route table: the WS routes of every feature, each declared with its contract and its
// schemas in the feature's ws-routes.ts (docs/adr/0006-websocket-contracts.md). The order is the
// order of the table.
export default [...adminWsRoutes, ...supportWsRoutes] satisfies WsRouteList
