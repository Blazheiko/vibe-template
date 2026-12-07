import type { Type } from '@arktype/type'

import { defaultValidator } from '#app/validate/index.js'
import type {
    HttpContext,
    RouteConfig,
    RouteItem,
    WsContext,
    routeList,
} from '#vendor/types/types.js'
import type { HttpMiddlewareName, WsMiddlewareName } from '#app/middlewares/kernel.js'
import type { RouteResponse } from '#app/routing/route-response.js'
import type {
    AnyContract,
    BodyOf,
    FieldsOf,
    KindOf,
    PathOf,
    PathParams,
    QueryOf,
    ResponseOf,
} from 'shared/contracts'
import type { QueryInputOf } from 'shared/schemas'

// The schemas of the routes declared through a contract (docs/adr/0005-route-contracts.md,
// "Цільовий стан"): one registry, keyed by the method and the path of the contract, so a route
// names its contract and nothing else. The registry lives in the backend: the schemas never
// reach the browser bundle, and the playground gets them from the serialized routes.

/** Makes a property impossible to satisfy, with the reason in the error message. */
export interface ContractMismatch<TReason extends string> {
    readonly __contractMismatch: TReason
}

/** `true` for `any` only: `1 & T` is `never` for every other type, so `0` fits it only then. */
type IsAny<T> = 0 extends 1 & T ? true : false

/**
 * Mutual assignability: structurally equal types are the same (an intersection and the flat
 * object, a readonly property and a mutable one), and `any` on either side is never the same as
 * anything, so a schema or a contract that lost its type does not pass silently.
 * Identity comparison (`AssertEqual` in shared) would refuse the structurally equal pairs.
 */
type Same<A, B> =
    IsAny<A> extends true
        ? false
        : IsAny<B> extends true
          ? false
          : [A] extends [B]
            ? [B] extends [A]
                ? true
                : false
            : false

/** What a schema accepts before it parses or fills defaults: what a client sends. */
type SchemaInput<TSchema> = TSchema extends { inferIn: infer TIn } ? TIn : never
/** What a schema hands to the handler. */
type SchemaOutput<TSchema> = TSchema extends { infer: infer TOut } ? TOut : never

/** A response type without its error branch. */
export type SuccessOf<T> = Exclude<T, { status: 'error' }>

/**
 * What the body schema of a route checks: the body of a JSON contract, the text fields of a
 * multipart one (its files are read from `httpData.files`, not validated by the schema).
 */
type CheckedBodyOf<C> = KindOf<C> extends 'multipart' ? FieldsOf<C> : BodyOf<C>

/** The schemas of one route. `body` and `query` are there exactly when the contract has them. */
export interface SchemaEntry {
    readonly body?: Type
    readonly query?: Type
    readonly response: Type
}

/**
 * What an entry has to be for its contract:
 * - a body schema whose input is exactly the contract's body type, and none without a body;
 * - a query schema whose `QueryInputOf` is exactly the contract's query: the same keys, the same
 *   optionality, and values as a client sends them (a parsed number as a number or its text, a
 *   date as text), and none without a query;
 * - a response schema whose success answers are exactly the contract's response type. The error
 *   branch is left out: every route shares one error envelope, and the client's type narrows its
 *   `details` on purpose (`WithCanonicalError` in shared/responses/error-response.ts).
 */
export type EntryCheck<C extends AnyContract, E> = ([BodyOf<C>] extends [undefined]
    ? { readonly body?: undefined }
    : {
          readonly body: E extends { body: infer B }
              ? Same<SchemaInput<B>, CheckedBodyOf<C>> extends true
                  ? unknown
                  : ContractMismatch<'the input of the body schema is not the body type of the contract'>
              : Type
      }) &
    ([QueryOf<C>] extends [undefined]
        ? { readonly query?: undefined }
        : {
              readonly query: E extends {
                  query: infer Q extends { inferIn: object; infer: object }
              }
                  ? Same<QueryInputOf<Q>, QueryOf<C>> extends true
                      ? unknown
                      : ContractMismatch<'what the query schema accepts is not the query type of the contract'>
                  : Type
          }) & {
        readonly response: E extends { response: infer R }
            ? Same<SuccessOf<SchemaOutput<R>>, SuccessOf<ResponseOf<C>>> extends true
                ? unknown
                : ContractMismatch<'the success answers of the response schema are not the response type of the contract'>
            : Type
    }

/** The registry key of a contract: `post /push-subscriptions`. */
export type ContractKey<C extends AnyContract> = `${C['method']} ${C['path']}`

const keyOf = (contract: AnyContract): string => `${contract.method} ${contract.path}`

/** The registry part of one group of contracts. */
export type GroupSchemas<
    G extends Record<string, AnyContract>,
    E extends { readonly [K in keyof G]?: SchemaEntry },
> = { readonly [K in keyof G as ContractKey<G[K]>]: Exclude<E[K], undefined> }

/**
 * The schemas of a group of contracts, one entry per contract of the group (a contract left out
 * does not compile). Each entry is checked against its contract by the compiler.
 */
export function contractSchemas<
    G extends Record<string, AnyContract>,
    // Optional here, so that a missing entry is reported as a missing property of `entries`
    // (the mapped type below requires every contract of the group).
    const E extends { readonly [K in keyof G]?: SchemaEntry },
>(group: G, entries: E & { readonly [K in keyof G]: EntryCheck<G[K], E[K]> }): GroupSchemas<G, E> {
    const registry: Record<string, SchemaEntry> = {}
    for (const name of Object.keys(group)) {
        const contract = group[name]
        const entry = (entries as Record<string, SchemaEntry | undefined>)[name]
        if (contract === undefined || entry === undefined) continue
        addEntry(registry, keyOf(contract), entry)
    }
    return registry as GroupSchemas<G, E>
}

/** A key the registry already has would be overwritten: two contracts would share one route. */
const addEntry = (registry: Record<string, SchemaEntry>, key: string, entry: SchemaEntry): void => {
    if (Object.prototype.hasOwnProperty.call(registry, key)) {
        throw new Error(`Route contract ${key} is declared twice`)
    }
    registry[key] = entry
}

type Merged<G extends readonly object[]> = G extends readonly [
    infer Head,
    ...infer Tail extends readonly object[],
]
    ? Head & Merged<Tail>
    : unknown

/**
 * The registry of the application from the parts of its groups. A spread would let a
 * later group overwrite an entry of an earlier one; this refuses a key two groups share, at
 * import, so neither the server nor a test starts with it.
 */
export function mergeContractSchemas<
    const G extends readonly Readonly<Record<string, SchemaEntry>>[],
>(...groups: G): Merged<G> {
    const registry: Record<string, SchemaEntry> = {}
    for (const group of groups) {
        for (const [key, entry] of Object.entries(group)) addEntry(registry, key, entry)
    }
    return registry as Merged<G>
}

/** The payload a handler sees: the output of the body schema. */
export type PayloadOf<TSchema> = TSchema extends { infer: infer T } ? T : unknown
/** The query a handler sees: the output of the query schema, or null without one (as at run time). */
export type QueryOutputOf<TSchema> = TSchema extends { infer: infer T } ? T : null

/**
 * The path parameters of a contract, as its handler reads them: a controller method
 * declares `HttpContext<Payload, Query, ParamsOf<typeof contracts.get>>`, and a parameter renamed
 * in the contract stops the build.
 */
export type ParamsOf<C extends AnyContract> = PathParams<PathOf<C>>

type EntryOf<R, C extends AnyContract> = ContractKey<C> extends keyof R ? R[ContractKey<C>] : never

/**
 * The handler of a contract route: a plain function type, so its parameter is checked
 * contravariantly. A handler that needs more than the route gives (a body field the schema does
 * not have, a typed payload on a route without a body) does not compile. The bivariant
 * `TypedHandler` stays for the routes from schemas only.
 */
type ContractHandler<TContext, TOut> = (context: TContext) => TOut | Promise<TOut>

/** The route table of the application's HTTP routes: group middlewares are HTTP kernel names. */
export type HttpRouteList = routeList<HttpMiddlewareName>
/** The route table of the application's WS routes: group middlewares are WS kernel names. */
export type WsRouteList = routeList<WsMiddlewareName>

/** The settings of a contract route: the rest of RouteConfig comes from the contract. */
export type RouteSettings<TMiddleware extends string> = Omit<
    RouteConfig<undefined, undefined, TMiddleware>,
    | 'url'
    | 'method'
    | 'contractPath'
    | 'validator'
    | 'queryValidator'
    | 'queryAllowExtra'
    | 'queryArrays'
    | 'ResponseSchema'
>

type ContractRouteInput<R, C extends AnyContract> = RouteSettings<HttpMiddlewareName> & {
    /** Method, path and the three types: packages/shared/src/contracts. */
    contract: C &
        (KindOf<C> extends 'ws'
            ? ContractMismatch<'an HTTP route needs an HTTP contract (defineWsRoute takes a wsContract)'>
            : ContractKey<C> extends keyof R
              ? unknown
              : ContractMismatch<'the contract has no entry in the schema registry'>)
    queryAllowExtra?: boolean
    /** Keys of the contract's query that may repeat; none for a contract without a query. */
    queryArrays?: readonly (keyof QueryOf<C> & string)[]
    // Without an entry the contract above is already the error; the handler is not checked.
    // NoInfer: the contract is what fixes `C`; a handler declared for another contract is an
    // error here, not a second guess at `C`.
    handler: [EntryOf<R, C>] extends [never]
        ? (...args: never[]) => unknown
        : NoInfer<
              ContractHandler<
                  HttpContext<
                      PayloadOf<EntryOf<R, C> extends { body: infer B } ? B : undefined>,
                      QueryOutputOf<EntryOf<R, C> extends { query: infer Q } ? Q : undefined>,
                      ParamsOf<C>
                  >,
                  RouteResponse<
                      EntryOf<R, C> extends { response: infer S extends Type } ? S : undefined
                  >
              >
          >
}

/**
 * Wraps an ArkType schema for query validation: undeclared keys are rejected (422), or removed
 * when the route allows extra keys. Morphs and defaults are kept.
 */
const applyStrictPolicy = <T>(schema: Type<T>, allowExtra: boolean): Type<T> =>
    schema.onUndeclaredKey(allowExtra ? 'delete' : 'reject') as Type<T>

/**
 * `defineRoute` for a registry: the method and the path come from the contract, the
 * schemas from the registry entry of the contract. Middlewares, limits and body kinds stay
 * settings of the route: the contract says nothing about them.
 */
export function contractRouteDefiner<R extends Readonly<Record<string, SchemaEntry>>>(registry: R) {
    return function defineRoute<C extends AnyContract>(
        config: ContractRouteInput<R, C>,
    ): RouteItem {
        const { contract, ...rest } = config
        const key = keyOf(contract)
        const entry = registry[key]
        if (contract.kind === 'ws') {
            throw new Error(`Route contract ${key} is a WS contract: declare it with defineWsRoute`)
        }
        if (entry === undefined) {
            throw new Error(`Route contract ${key} has no entry in the schema registry`)
        }
        return toContractRoute(contract, entry, rest)
    }
}

/**
 * The route of an HTTP contract and its schemas: the method and the path from the contract, the
 * validators and the response schema from the schemas, the rest from the route's settings.
 */
export function toContractRoute(
    contract: AnyContract,
    entry: SchemaEntry,
    settings: { readonly queryAllowExtra?: boolean | undefined; readonly handler: unknown },
): RouteItem {
    if (contract.kind === 'ws') {
        throw new Error(
            `Route contract ${keyOf(contract)} is a WS contract: declare it with defineWsRoute`,
        )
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

type WsContractRouteInput<R, C extends AnyContract> = RouteSettings<WsMiddlewareName> & {
    /** Event, payload and reply: packages/shared/src/contracts/ws.ts. */
    contract: C &
        (KindOf<C> extends 'ws'
            ? ContractKey<C> extends keyof R
                ? unknown
                : ContractMismatch<'the contract has no entry in the schema registry'>
            : ContractMismatch<'a WS route needs a WS contract (wsContract)'>)
    // Without an entry the contract above is already the error; the handler is not checked.
    // NoInfer, as for HTTP: the contract is what fixes `C`, never the handler.
    handler: [EntryOf<R, C>] extends [never]
        ? (...args: never[]) => unknown
        : NoInfer<
              ContractHandler<
                  WsContext<PayloadOf<EntryOf<R, C> extends { body: infer B } ? B : undefined>>,
                  RouteResponse<
                      EntryOf<R, C> extends { response: infer S extends Type } ? S : undefined
                  >
              >
          >
}

/**
 * `defineWsRoute` for a registry (ADR 0006): the event comes from the contract, the payload and
 * reply schemas from its registry entry. Middlewares and limits stay settings of the route.
 */
export function contractWsRouteDefiner<R extends Readonly<Record<string, SchemaEntry>>>(
    registry: R,
) {
    return function defineWsRoute<C extends AnyContract>(
        config: WsContractRouteInput<R, C>,
    ): RouteItem {
        const { contract, ...rest } = config
        const key = keyOf(contract)
        const entry = registry[key]
        if (contract.kind !== 'ws') {
            throw new Error(`Route contract ${key} is not a WS contract`)
        }
        if (entry === undefined) {
            throw new Error(`Route contract ${key} has no entry in the schema registry`)
        }
        return {
            ...rest,
            url: contract.path,
            method: 'ws',
            contractPath: contract.path,
            validator: entry.body !== undefined ? defaultValidator(entry.body) : undefined,
            ResponseSchema: entry.response,
        } as RouteItem
    }
}
