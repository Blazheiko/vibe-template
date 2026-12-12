import type { Type } from '@arktype/type'
import { Result } from 'better-result'
import type { Permission } from 'shared/access'
import type { AnyContract, KindOf, QueryOf } from 'shared/contracts'

import type { HttpContext, RouteItem, WsContext, groupRouteItem } from '#vendor/types/types.js'
import type { HttpMiddlewareName, WsMiddlewareName } from '#app/middlewares/kernel.js'
import type { RouteResponse } from '#app/routing/route-response.js'
import { defaultValidator } from '#vendor/validation/index.js'
import {
    type ContractMismatch,
    type EntryCheck,
    type ParamsOf,
    type PayloadOf,
    type QueryOutputOf,
    type RouteSettings,
    type SchemaEntry,
    type SuccessOf,
} from '#app/routing/contract-types.js'
import { mapControllerError } from '#app/controllers/shared/controller-error.js'
import { requireUserId } from '#app/controllers/shared/require-user-id.js'
import type { UserId } from '#app/domain/ids.js'
import { unauthorized, type AppResult } from '#app/services/shared/errors.js'

// A route that names its schemas next to its handler (docs/adr/0005-route-contracts.md,
// "Схеми біля маршруту"; docs/adr/0006-websocket-contracts.md for WS), the one way to declare a
// route of the application, HTTP (`defineRoute`) or WS (`defineWsRoute`): one call ties the
// client descriptor of `shared/contracts` to the runtime schemas, and the compiler checks them
// against each other there (`EntryCheck`). The handler answers what the response schema
// accepts, for any contract (`ok | unavailable`, a redirect); `fromResult` adapts a handler that
// answers an AppResult.

type BodySchemaOf<E> = E extends { body: infer B } ? B : undefined
type QuerySchemaOf<E> = E extends { query: infer Q } ? Q : undefined
type ResponseSchemaOf<E> = E extends { response: infer S extends Type } ? S : undefined

/** The context of the handler: the payload and the query as their schemas parse them. */
export type RouteContext<C extends AnyContract, E> = HttpContext<
    PayloadOf<BodySchemaOf<E>>,
    QueryOutputOf<QuerySchemaOf<E>>,
    ParamsOf<C>
>

/** What the handler answers: what the response schema of the route accepts. */
type RouteAnswer<E> = RouteResponse<ResponseSchemaOf<E>>

type HttpContractCheck<C extends AnyContract> =
    KindOf<C> extends 'ws' ? ContractMismatch<'an HTTP route needs an HTTP contract'> : unknown

type LocalRouteInput<C extends AnyContract, E, THandler> = RouteSettings<HttpMiddlewareName> & {
    /** Method, path and the three types: packages/shared/src/contracts. */
    contract: C & HttpContractCheck<C>
    /** The runtime schemas of the contract, checked against its types. */
    schemas: E & EntryCheck<C, E>
    queryAllowExtra?: boolean
    /** Keys of the contract's query that may repeat; none for a contract without a query. */
    queryArrays?: readonly (keyof QueryOf<C> & string)[]
    // NoInfer: the contract and the schemas fix the types; the handler is checked against them.
    handler: NoInfer<THandler>
}

/**
 * Wraps an ArkType schema for query validation: undeclared keys are rejected (422), or removed
 * when the route allows extra keys. Morphs and defaults are kept.
 */
const applyStrictPolicy = <T>(schema: Type<T>, allowExtra: boolean): Type<T> =>
    schema.onUndeclaredKey(allowExtra ? 'delete' : 'reject') as Type<T>

/**
 * The route of an HTTP contract and its schemas: the method and the path from the contract, the
 * validators and the response schema from the schemas, the rest from the route's settings.
 */
const toContractRoute = (
    contract: AnyContract,
    entry: SchemaEntry,
    settings: { readonly queryAllowExtra?: boolean | undefined; readonly handler: unknown },
): RouteItem => {
    const key = `${contract.method} ${contract.path}`
    if (contract.kind === 'ws') {
        throw new Error(`Route contract ${key} is a WS contract: declare it with defineWsRoute`)
    }
    return {
        ...settings,
        // A multipart contract accepts nothing else: the body kind follows the contract.
        ...(contract.kind === 'multipart' ? { allowedContentTypes: ['multipart'] } : {}),
        url: contract.path,
        method: contract.method,
        contractPath: contract.path,
        validator: entry.body !== undefined ? defaultValidator(entry.body) : undefined,
        queryValidator:
            entry.query !== undefined
                ? defaultValidator(
                      applyStrictPolicy(entry.query, settings.queryAllowExtra === true),
                  )
                : undefined,
        ResponseSchema: entry.response,
    } as RouteItem
}

/** The routes declared here, HTTP and WS, so a test can tell that a route names its schemas. */
const routesWithLocalSchemas = new WeakSet<RouteItem>()

/** The route was declared here, with its schemas next to it (not assembled by hand). */
export const hasLocalSchemas = (route: RouteItem): boolean => routesWithLocalSchemas.has(route)

const localRoute = (
    contract: AnyContract,
    schemas: SchemaEntry,
    settings: { readonly queryAllowExtra?: boolean | undefined; readonly handler: unknown },
): RouteItem => {
    const route = toContractRoute(contract, schemas, settings)
    routesWithLocalSchemas.add(route)
    return route
}

/**
 * A route of a contract with its schemas next to it. The schemas never reach the browser
 * bundle: the module that calls this is a backend module.
 */
export function defineRoute<C extends AnyContract, const E extends SchemaEntry>(
    config: LocalRouteInput<
        C,
        E,
        (context: RouteContext<C, E>) => RouteAnswer<E> | Promise<RouteAnswer<E>>
    >,
): RouteItem {
    const { contract, schemas, ...settings } = config
    return localRoute(contract, schemas, settings)
}

type WsContractCheck<C extends AnyContract> =
    KindOf<C> extends 'ws'
        ? unknown
        : ContractMismatch<'a WS route needs a WS contract (wsContract)'>

/** The context of a WS handler: the payload as the route's body schema parses it. */
export type WsRouteContext<E> = WsContext<PayloadOf<BodySchemaOf<E>>>

type WsRouteInput<C extends AnyContract, E> = RouteSettings<WsMiddlewareName> & {
    /** Event, payload and reply: packages/shared/src/contracts/ws.ts. */
    contract: C & WsContractCheck<C>
    /** The runtime schemas of the contract (`body` for the payload, `response` for the reply). */
    schemas: E & EntryCheck<C, E>
    // NoInfer, as for HTTP: the contract and the schemas fix the types, never the handler.
    handler: NoInfer<(context: WsRouteContext<E>) => RouteAnswer<E> | Promise<RouteAnswer<E>>>
}

/**
 * A WS route of a contract with its schemas next to it (ADR 0006): the event from the contract,
 * the payload validator and the reply schema from `schemas`; middlewares (`ws_can:<permission>`)
 * and limits stay settings of the route and its group. The handler gets the payload as the body
 * schema parses it and answers what the response schema accepts.
 */
export function defineWsRoute<C extends AnyContract, const E extends SchemaEntry>(
    config: WsRouteInput<C, E>,
): RouteItem {
    const { contract, schemas, ...settings } = config
    if (contract.kind !== 'ws') {
        throw new Error(`Route contract ${contract.method} ${contract.path} is not a WS contract`)
    }
    const route = {
        ...settings,
        url: contract.path,
        method: 'ws',
        contractPath: contract.path,
        validator: schemas.body !== undefined ? defaultValidator(schemas.body) : undefined,
        ResponseSchema: schemas.response,
    } as RouteItem
    routesWithLocalSchemas.add(route)
    return route
}

/** Where an authenticated route keeps the route its group places. */
const ROUTE_KEY: unique symbol = Symbol('authenticatedRoute')

/**
 * A route of an authenticated group. Not a RouteItem: it has no URL nor handler of its own, so it
 * is placed nowhere but in `authenticatedGroup`, which is what gives its handler the user id.
 */
export interface AuthenticatedRoute {
    readonly [ROUTE_KEY]: RouteItem
}

/**
 * A route whose handler gets the id of the signed-in user as its second argument. Its group is
 * an `authenticatedGroup`; the handler is not called without a signed-in user (401).
 */
export function defineAuthenticatedRoute<C extends AnyContract, const E extends SchemaEntry>(
    config: LocalRouteInput<
        C,
        E,
        (context: RouteContext<C, E>, userId: UserId) => RouteAnswer<E> | Promise<RouteAnswer<E>>
    >,
): AuthenticatedRoute {
    const { contract, schemas, handler, ...settings } = config
    // The router calls the handler with the context its schemas built: the types above are what
    // the compiler checked; here the context is only passed through.
    const answer: (context: HttpContext<unknown, unknown>, userId: UserId) => unknown =
        handler as never
    const route = localRoute(contract, schemas, {
        ...settings,
        // The handler checks the session itself: removing `auth_guard` from the chain, or a
        // middleware that let the request through, still never calls it without a user.
        handler: (context: HttpContext<unknown, unknown>) => {
            const userId = requireUserId(context)
            if (userId === null) return mapControllerError(context, unauthorized())
            return answer(context, userId)
        },
    })
    return { [ROUTE_KEY]: route }
}

/**
 * An authenticated route placed in a group that also holds routes for anonymous callers (the
 * `auth` group): `auth_guard` becomes its first own middleware, so it runs after the group's
 * middlewares and before the route's others, as in an `authenticatedGroup`. The handler gets the
 * user id and is not called without a signed-in user (401).
 */
export function signedInRoute(item: AuthenticatedRoute): RouteItem {
    const route = item[ROUTE_KEY]
    const placed: RouteItem = {
        ...route,
        middlewares: ['auth_guard', ...(route.middlewares ?? [])],
    }
    routesWithLocalSchemas.add(placed)
    return placed
}

/** The middlewares a group runs before authentication. */
type PreAuthMiddleware = Extract<HttpMiddlewareName, 'session_web' | 'csrf_guard'>
const PRE_AUTH_MIDDLEWARES: readonly string[] = [
    'session_web',
    'csrf_guard',
] satisfies readonly PreAuthMiddleware[]

type AuthenticatedGroupInput = Omit<groupRouteItem<HttpMiddlewareName>, 'group' | 'middlewares'> & {
    /** The routes of the group, each declared with `defineAuthenticatedRoute`. */
    group: readonly AuthenticatedRoute[]
    /**
     * The middlewares before `auth_guard`. `session_web` and `csrf_guard` stay explicit here, a
     * decision of each group; nothing else runs before the user is known.
     */
    middlewares?: readonly PreAuthMiddleware[]
    /**
     * The permissions of every route of the group, checked after `auth_guard` (`can:<permission>`):
     * a request without a user is a 401, never a 403. A route adds its own in `middlewares`,
     * which run after the group's.
     */
    permissions?: readonly Permission[]
}

/**
 * A group of routes for the signed-in user only: the group's middlewares, then `auth_guard`, then
 * the group's permissions; each handler gets the user id (a route without a user is answered 401
 * before its handler).
 */
export function authenticatedGroup(
    config: AuthenticatedGroupInput,
): groupRouteItem<HttpMiddlewareName> {
    const { group, middlewares = [], permissions = [], ...rest } = config
    // The type says the same; a cast must not put a permission check before authentication.
    const misplaced = middlewares.filter((name) => !PRE_AUTH_MIDDLEWARES.includes(name))
    if (misplaced.length > 0) {
        throw new Error(
            `authenticatedGroup ${rest.prefix}: ${misplaced.join(', ')} cannot run before auth_guard`,
        )
    }
    return {
        ...rest,
        middlewares: [
            ...middlewares,
            'auth_guard',
            ...permissions.map((permission) => `can:${permission}` as const),
        ],
        group: group.map((item) => item[ROUTE_KEY]),
    }
}

/** `Omit` for each member of a union. */
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

/**
 * What a handler answers on success for a response type: its success body without `status`,
 * which `fromResult` adds. A controller declares `AppResult<SuccessValue<SomeResponse>>`.
 */
export type SuccessValue<TResponse> = DistributiveOmit<SuccessOf<TResponse>, 'status'>

type ErrorAnswer = ReturnType<typeof mapControllerError>
type ErrorContext = Pick<HttpContext<unknown, unknown>, 'responseData' | 'logger' | 'signal'>

/**
 * Adapts a handler that answers an AppResult, for a route whose success answers carry
 * `status: 'success'`: an error becomes the canonical error answer (`mapControllerError`), a value
 * the body with `status: 'success'`. The status is set last, so a value cannot replace it, and
 * the type says the same: a `status` of the value is replaced, never intersected into `never`.
 */
export function fromResult<
    TContext extends ErrorContext,
    TArgs extends readonly unknown[],
    T extends object,
>(
    handler: (context: TContext, ...rest: TArgs) => AppResult<T> | Promise<AppResult<T>>,
): (
    context: TContext,
    ...rest: TArgs
) => Promise<ErrorAnswer | (DistributiveOmit<T, 'status'> & { status: 'success' })> {
    return async (context, ...rest) => {
        const result = await handler(context, ...rest)
        if (Result.isError(result)) return mapControllerError(context, result.error)
        return { ...result.value, status: 'success' as const }
    }
}
