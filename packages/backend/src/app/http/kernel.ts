import { PERMISSIONS, type Permission } from 'shared/access'

import sessionWeb from '#vendor/utils/middlewares/ws/session-web.js'
import authGuard from '#vendor/utils/middlewares/core/auth-guard.js'
import csrfGuard from '#app/middlewares/csrf-guard.js'
import { permissionGuard } from '#app/middlewares/permission-guard.js'
import { wsPermissionGuard } from '#app/middlewares/ws-permission-guard.js'
import type { Middleware, routeList, WsContext } from '#vendor/types/types.js'
import type { MiddlewareMaps } from '#vendor/utils/middlewares/core/middleware-maps.js'

/**
 * The names a route or a group of HTTP routes may list in `middlewares`: the keys of
 * `httpMiddlewares`. A misspelt name, a permission the catalog does not have or a WS middleware
 * does not compile (the router still refuses an unknown name at run time).
 */
export type HttpMiddlewareName = 'session_web' | 'csrf_guard' | 'auth_guard' | `can:${Permission}`

/** The names a WS route or group may list in `middlewares`: the keys of `wsMiddlewares`. */
export type WsMiddlewareName = `ws_can:${Permission}`

/** The route table of the application's HTTP routes: group middlewares are HTTP kernel names. */
export type HttpRouteList = routeList<HttpMiddlewareName>
/** The route table of the application's WS routes: group middlewares are WS kernel names. */
export type WsRouteList = routeList<WsMiddlewareName>

// One `can:<permission>` (HTTP) and one `ws_can:<permission>` (WS) per permission
// of the catalog in shared/access; a route names the permission it needs.
const byPermission = <TPrefix extends string, TContext>(
    prefix: TPrefix,
    guard: (permission: Permission) => Middleware<TContext>,
): Record<`${TPrefix}${Permission}`, Middleware<TContext>> =>
    // Object.fromEntries types its keys as string; the entries are one per permission.
    Object.fromEntries(
        PERMISSIONS.map((permission) => [`${prefix}${permission}`, guard(permission)]),
    ) as Record<`${TPrefix}${Permission}`, Middleware<TContext>>

// Two maps, one per transport: a middleware gets the context type it was written for.
// A route naming a middleware of the other transport does not compile, and fails at run time
// like an unknown name.
export const httpMiddlewares: Readonly<Record<HttpMiddlewareName, Middleware>> = {
    session_web: sessionWeb,
    csrf_guard: csrfGuard,
    auth_guard: authGuard,
    ...byPermission('can:', permissionGuard),
}

export const wsMiddlewares: Readonly<Record<WsMiddlewareName, Middleware<WsContext>>> = {
    ...byPermission('ws_can:', wsPermissionGuard),
}

/** Both maps, as `initServer` receives them with the routes (src/index.ts). */
export const appMiddlewares: MiddlewareMaps = { http: httpMiddlewares, ws: wsMiddlewares }
