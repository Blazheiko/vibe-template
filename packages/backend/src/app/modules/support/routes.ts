import type { HttpRouteList } from '#app/routing/contract-types.js'
import { supportRoutes } from '#app/features/support/routes.js'

// The HTTP routes of the `support` module, in table order: the entry of the `routes` slot of
// app/routes/http-routes.ts.
export const supportModuleRoutes: HttpRouteList = [...supportRoutes]
