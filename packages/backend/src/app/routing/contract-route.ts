import type { Type } from '@arktype/type'
import { Result } from 'better-result'

import type { HttpContext, RouteItem, groupRouteItem } from '#vendor/types/types.js'
import type { HttpMiddlewareName } from '#app/middlewares/kernel.js'
import type { RouteResponse } from '#app/routing/route-response.js'
import {
    toContractRoute,
    type ContractMismatch,
    type EntryCheck,
    type ParamsOf,
    type PayloadOf,
    type QueryOutputOf,
    type RouteSettings,
    type SchemaEntry,
    type SuccessOf,
} from '#app/routing/contract-registry.js'
import { mapControllerError } from '#app/controllers/shared/controller-error.js'
import { requireUserId } from '#app/controllers/shared/require-user-id.js'
import type { UserId } from '#app/domain/ids.js'
import { unauthorized, type AppResult } from '#app/services/shared/errors.js'
import type { AnyContract, KindOf, QueryOf, ResponseOf } from 'shared/contracts'

// A route that names its schemas next to its handler (docs/adr/0005-route-contracts.md,
// "Схеми біля маршруту"): one call ties the client descriptor of `shared/contracts` to the
// runtime schemas, and the compiler checks them against each other there, as it checks a registry
// entry. The handler answers an AppResult: an error becomes the canonical error answer, a value
// becomes the body with `status: 'success'`.

/** `Omit` for each member of a union: the success body of a route without its `status`. */
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

/**
 * What a handler answers on success for a response type: its success body without `status`,
 * which the route adds. A controller declares `AppResult<SuccessValue<SomeResponse>>`.
 */
export type SuccessValue<TResponse> = DistributiveOmit<SuccessOf<TResponse>, 'status'>

/** The success value of a route from its response schema. */
export type SuccessBody<TResponseSchema> = SuccessValue<RouteResponse<TResponseSchema>>

type BodySchemaOf<E> = E extends { body: infer B } ? B : undefined
type QuerySchemaOf<E> = E extends { query: infer Q } ? Q : undefined
type ResponseSchemaOf<E> = E extends { response: infer S extends Type } ? S : undefined

/** The context of the handler: the payload and the query as their schemas parse them. */
export type RouteContext<C extends AnyContract, E> = HttpContext<
    PayloadOf<BodySchemaOf<E>>,
    QueryOutputOf<QuerySchemaOf<E>>,
    ParamsOf<C>
>

type RouteAnswer<E> = AppResult<SuccessBody<ResponseSchemaOf<E>>>

/**
 * The contract of a route with local schemas: an HTTP contract whose success answers carry
 * `status: 'success'`, the one the route adds.
 */
type HttpContractCheck<C extends AnyContract> =
    KindOf<C> extends 'ws'
        ? ContractMismatch<'an HTTP route needs an HTTP contract'>
        : [SuccessOf<ResponseOf<C>>] extends [{ status: 'success' }]
          ? unknown
          : ContractMismatch<'the success answers of the contract do not carry status: success'>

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

type ErrorAnswer = ReturnType<typeof mapControllerError>

/** The body of a handler's answer: the canonical error, or the value with `status: 'success'`. */
const toBody = <T extends object>(
    context: HttpContext<unknown, unknown>,
    result: AppResult<T>,
): ErrorAnswer | ({ status: 'success' } & T) =>
    Result.isError(result)
        ? mapControllerError(context, result.error)
        : { status: 'success' as const, ...result.value }

/** A handler as the route layer calls it, on the context the router built for the route. */
type AnyAnswer = AppResult<object> | Promise<AppResult<object>>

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
    const { contract, schemas, handler, ...settings } = config
    // The router calls the handler with the context its schemas built: the types above are
    // what the compiler checked; here the context is only passed through.
    const answer: (context: HttpContext<unknown, unknown>) => AnyAnswer = handler as never
    return toContractRoute(contract, schemas, {
        ...settings,
        handler: async (context: HttpContext<unknown, unknown>) =>
            toBody(context, await answer(context)),
    })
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
    const answer: (context: HttpContext<unknown, unknown>, userId: UserId) => AnyAnswer =
        handler as never
    const route = toContractRoute(contract, schemas, {
        ...settings,
        // The handler checks the session itself: removing `auth_guard` from the chain, or a
        // middleware that let the request through, still never calls it without a user.
        handler: async (context: HttpContext<unknown, unknown>) => {
            const userId = requireUserId(context)
            if (userId === null) return mapControllerError(context, unauthorized())
            return toBody(context, await answer(context, userId))
        },
    })
    return { [ROUTE_KEY]: route }
}

type AuthenticatedGroupInput = Omit<groupRouteItem<HttpMiddlewareName>, 'group' | 'middlewares'> & {
    /** The routes of the group, each declared with `defineAuthenticatedRoute`. */
    group: readonly AuthenticatedRoute[]
    /**
     * The middlewares before `auth_guard`, which the group adds last. `session_web` and
     * `csrf_guard` stay explicit here, a decision of each group.
     */
    middlewares?: readonly Exclude<HttpMiddlewareName, 'auth_guard'>[]
}

/**
 * A group of routes for the signed-in user only: `auth_guard` after the group's middlewares, and
 * each handler gets the user id (a route without a user is answered 401 before its handler).
 */
export function authenticatedGroup(
    config: AuthenticatedGroupInput,
): groupRouteItem<HttpMiddlewareName> {
    const { group, middlewares = [], ...rest } = config
    return {
        ...rest,
        middlewares: [...middlewares, 'auth_guard'],
        group: group.map((item) => item[ROUTE_KEY]),
    }
}
