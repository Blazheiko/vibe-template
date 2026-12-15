import type { Type } from '@arktype/type'
import type { AnyContract } from 'shared/contracts'

import type { RouteItem } from '#vendor/types/types.js'
import { defaultValidator } from '#vendor/validation/index.js'
import type { SchemaEntry } from '#vendor/routing/contract-types.js'

// The assembly of a route from a contract of `shared/contracts` and its runtime schemas
// (docs/adr/0005-route-contracts.md, docs/adr/0006-websocket-contracts.md): the method, the path
// or the event from the contract, the validators and the response schema from the schemas, the
// rest from the route's settings. Which middlewares a route names and what a handler answers on
// an error are the application's (app/http/contract-route.ts); here they pass through.

/** What a route passes through untouched: its middlewares, limits, handler and the rest. */
export interface RouteSettingsInput {
    readonly queryAllowExtra?: boolean | undefined
    readonly handler: unknown
}

/**
 * Wraps an ArkType schema for query validation: undeclared keys are rejected (422), or removed
 * when the route allows extra keys. Morphs and defaults are kept.
 */
export const applyStrictPolicy = <T>(schema: Type<T>, allowExtra: boolean): Type<T> =>
    schema.onUndeclaredKey(allowExtra ? 'delete' : 'reject') as Type<T>

/** The routes assembled here, HTTP and WS, so a test can tell that a route names its schemas. */
const routesWithLocalSchemas = new WeakSet<RouteItem>()

/** The route was assembled from a contract with its schemas next to it (not built by hand). */
export const hasLocalSchemas = (route: RouteItem): boolean => routesWithLocalSchemas.has(route)

/**
 * Marks a route derived from an assembled one (the same route placed with other middlewares) as
 * declared with its schemas.
 */
export const markLocalSchemas = (route: RouteItem): RouteItem => {
    routesWithLocalSchemas.add(route)
    return route
}

/** The HTTP route of a contract and its schemas. A WS contract is refused. */
export const assembleContractRoute = (
    contract: AnyContract,
    entry: SchemaEntry,
    settings: RouteSettingsInput,
): RouteItem => {
    const key = `${contract.method} ${contract.path}`
    if (contract.kind === 'ws') {
        throw new Error(`Route contract ${key} is a WS contract: declare it with defineWsRoute`)
    }
    return markLocalSchemas({
        ...settings,
        // A multipart contract accepts nothing else: the body kind follows the contract.
        ...(contract.kind === 'multipart' ? { allowedContentTypes: ['multipart'] } : {}),
        ...(contract.files !== undefined
            ? {
                  multipartFiles: contract.files.map((field) =>
                      typeof field === 'string'
                          ? { name: field, required: true }
                          : { name: field.name, required: false },
                  ),
              }
            : {}),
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
    } as RouteItem)
}

/** The WS route of a WS contract and its schemas (`body` for the payload, `response` for the reply). */
export const assembleContractWsRoute = (
    contract: AnyContract,
    entry: SchemaEntry,
    settings: Omit<RouteSettingsInput, 'queryAllowExtra'>,
): RouteItem => {
    if (contract.kind !== 'ws') {
        throw new Error(`Route contract ${contract.method} ${contract.path} is not a WS contract`)
    }
    return markLocalSchemas({
        ...settings,
        url: contract.path,
        method: 'ws',
        contractPath: contract.path,
        validator: entry.body !== undefined ? defaultValidator(entry.body) : undefined,
        ResponseSchema: entry.response,
    } as RouteItem)
}
