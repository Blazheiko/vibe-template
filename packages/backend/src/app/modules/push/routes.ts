import type { HttpRouteList } from '#app/routing/contract-types.js'
import { pushSubscriptionRoutes } from '#app/features/push-subscriptions/routes.js'

// The HTTP routes of the `push` module, in table order: the entry of the `routes` slot of
// app/routes/http-routes.ts. The public VAPID key first, then the subscriptions of the user.
export const pushModuleRoutes: HttpRouteList = pushSubscriptionRoutes
