// What a middleware tells the routes doc about itself: the answers it may give instead of the
// route and what a request must carry to pass it. The core names no middleware of the
// application; each middleware describes itself (`describeMiddleware`), and the serializer reads
// the description of every middleware a route runs, its groups' included (serialize-routes.ts).

/** An answer a middleware may give instead of the route. */
export interface MiddlewareDocResponse {
    readonly status: number
    readonly description: string
    /**
     * A boolean setting of the route (`allowInRecovery`) that exempts it from this answer: a route
     * with the setting `true` does not get it.
     */
    readonly unlessRoute?: string
}

/**
 * The security schemes the doc knows. Their wire names (the cookie, the header) are the
 * application's and are given to the OpenAPI generator (openapi.ts), never named here.
 * - `sessionCookie`: the session cookie;
 * - `csrfToken`: the CSRF token header, checked against the token of the session.
 */
export type SecuritySchemeId = 'sessionCookie' | 'csrfToken'

export interface MiddlewareDoc {
    readonly responses?: readonly MiddlewareDocResponse[]
    /** The schemes a request needs to pass the middleware, all of them. */
    readonly security?: readonly SecuritySchemeId[]
    /**
     * The route methods (`post`, `del`, …) the middleware acts on; absent means every method.
     * A route of another method gets neither its responses nor its security.
     */
    readonly methods?: readonly string[]
}

const docs = new WeakMap<object, MiddlewareDoc>()

/** Attaches the description to the middleware and returns the same function. */
export function describeMiddleware<T extends object>(middleware: T, doc: MiddlewareDoc): T {
    docs.set(middleware, doc)
    return middleware
}

/** The description of a middleware, or undefined for one that has none. */
export function middlewareDocOf(middleware: unknown): MiddlewareDoc | undefined {
    if (
        typeof middleware !== 'function' &&
        (typeof middleware !== 'object' || middleware === null)
    ) {
        return undefined
    }
    return docs.get(middleware)
}
