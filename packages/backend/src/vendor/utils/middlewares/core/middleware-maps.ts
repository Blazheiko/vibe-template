import type { HttpContext, Middleware, WsContext } from '#vendor/types/types.js'

/**
 * The middlewares a route may name, by name, one map per transport: a middleware gets the context
 * type it was written for. The application builds them (its kernel) and hands them to the core
 * with its routes, through `initServer`.
 */
export interface MiddlewareMaps {
    readonly http: Readonly<Record<string, Middleware<HttpContext>>>
    readonly ws: Readonly<Record<string, Middleware<WsContext>>>
}

let current: MiddlewareMaps | undefined

/** Sets the maps the executor reads; `initServer` calls it before it registers a route. */
export const setMiddlewareMaps = (maps: MiddlewareMaps): void => {
    current = maps
}

/**
 * The maps `initServer` received. Throws before that: a route that names a middleware is never
 * run as if it named none.
 */
export const middlewareMaps = (): MiddlewareMaps => {
    if (current === undefined) {
        throw new Error('No middleware maps: initServer receives them with the routes')
    }
    return current
}
