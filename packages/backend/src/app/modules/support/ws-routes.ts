import type { WsRouteList } from '#app/http/kernel.js'
import { supportWsRoutes } from '#app/features/support/ws-routes.js'

// The WS routes of the `support` module: the entry of the `ws-routes` slot of
// app/http/ws-routes.ts.
export const supportModuleWsRoutes: WsRouteList = [...supportWsRoutes]
