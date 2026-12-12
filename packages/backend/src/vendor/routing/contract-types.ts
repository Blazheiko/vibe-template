import type { Type } from '@arktype/type'

import type { RouteConfig, routeList } from '#vendor/types/types.js'
import type { HttpMiddlewareName, WsMiddlewareName } from '#app/middlewares/kernel.js'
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

// The types every contract route shares (docs/adr/0005-route-contracts.md,
// docs/adr/0006-websocket-contracts.md): `EntryCheck` checks the schemas a route names next to it
// against the types of its contract, for HTTP (`defineRoute`) and WS (`defineWsRoute`) alike, both
// in app/routing/contract-route.ts. There is no schema registry: a route's schemas live in its
// feature's routes.ts / ws-routes.ts, in the backend, so they never reach the browser bundle.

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

/** The payload a handler sees: the output of the body schema. */
export type PayloadOf<TSchema> = TSchema extends { infer: infer T } ? T : unknown
/**
 * The query a handler sees: the output of the query schema, or null without one (as at run
 * time).
 */
export type QueryOutputOf<TSchema> = TSchema extends { infer: infer T } ? T : null

/**
 * The path parameters of a contract, as its handler reads them: a controller method
 * declares `HttpContext<Payload, Query, ParamsOf<typeof contracts.get>>`, and a parameter renamed
 * in the contract stops the build.
 */
export type ParamsOf<C extends AnyContract> = PathParams<PathOf<C>>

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
