import type { HttpRouteList } from '#app/routing/contract-types.js'
import { oauthRoutes } from '#app/features/oauth/routes.js'

// The HTTP routes of the `oauth` module, in table order: the entry of the `routes` slot of
// app/routes/http-routes.ts. OAuth sign-in (`auth/oauth`) and the sign-in methods of the account
// (`auth/sign-in-methods`), each group with its own session, CSRF and limit.
export const oauthModuleRoutes: HttpRouteList = oauthRoutes
