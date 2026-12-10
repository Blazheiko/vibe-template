import { adminWsRoutes } from '#app/features/admin/ws-routes.js'
import type { WsRouteList } from '#app/routing/contract-types.js'
// @module-imports
import { supportModuleWsRoutes } from '#app/modules/support/ws-routes.js'

// The WS route table: the WS routes of every feature, each declared with its contract and its
// schemas in the feature's ws-routes.ts (docs/adr/0006-websocket-contracts.md). The order is the
// order of the table. A module adds its WS routes at the `ws-routes` slot, through its
// ws-routes.ts.
export default [
    ...adminWsRoutes,
    // @module-slot ws-routes
    ...supportModuleWsRoutes,
] satisfies WsRouteList
