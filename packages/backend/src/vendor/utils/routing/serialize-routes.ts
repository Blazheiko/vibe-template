import type { Type } from '@arktype/type'
import {
    serializeArkSchema,
    type SerializedArkSchema,
    type SerializedSchemaField,
} from '#vendor/utils/tooling/serialize-ark-schema.js'
import { resolveMaxBodySize, type BodyKind } from '#vendor/utils/network/http-request-handlers.js'
import { isBodyMethod } from '#vendor/utils/routing/body-methods.js'
import type { Method } from '#vendor/types/types.js'

function isArkType(value: unknown): value is Type {
    if (value === null || value === undefined) return false
    if (typeof value !== 'object' && typeof value !== 'function') return false
    return 'expression' in value && 'json' in value && typeof value.expression === 'string'
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isSchemaField(value: unknown): value is SerializedSchemaField {
    return (
        isRecord(value) &&
        typeof value['name'] === 'string' &&
        typeof value['type'] === 'string' &&
        typeof value['required'] === 'boolean'
    )
}

const JSON_SCHEMA_KEYS = ['type', 'properties', 'anyOf', 'oneOf', 'allOf', '$ref', 'enum', 'const']

function isJsonSchema(value: unknown): value is Record<string, unknown> {
    return isRecord(value) && JSON_SCHEMA_KEYS.some((key) => key in value)
}

function jsonSchemaType(schema: unknown): string {
    if (!isRecord(schema)) return 'unknown'
    const { type } = schema
    if (typeof type === 'string') return type
    if (Array.isArray(type)) return type.filter((item) => typeof item === 'string').join(' | ')
    if ('const' in schema) return JSON.stringify(schema['const'])
    if (Array.isArray(schema['enum'])) {
        return schema['enum'].map((item) => JSON.stringify(item)).join(' | ')
    }
    return 'unknown'
}

// Top-level object properties only, like the `fields` summary of serializeArkSchema.
function jsonSchemaFields(schema: Record<string, unknown>): SerializedSchemaField[] {
    const { properties } = schema
    if (!isRecord(properties)) return []
    const required = Array.isArray(schema['required']) ? schema['required'] : []
    return Object.entries(properties).map(([name, property]) => ({
        name,
        type: jsonSchemaType(property),
        required: required.includes(name),
    }))
}

/**
 * Turns what `validator.describe()` returns into the doc schema shape. Accepted:
 * - an ArkType Type (the default adapter);
 * - a ready descriptor `{ expression: string, fields?, jsonSchema? }`, for an
 *   adapter that serializes its own schemas;
 * - a plain JSON Schema object (what most validation libraries can export).
 * Anything else (no describe(), a predicate validator) gives no schema; the route
 * itself is still serialized.
 */
function describeSchema(validator: unknown): SerializedArkSchema | undefined {
    const described = (validator as { describe?: () => unknown } | undefined)?.describe?.()

    if (isArkType(described)) return serializeArkSchema(described)

    if (isRecord(described) && typeof described['expression'] === 'string') {
        const fields = Array.isArray(described['fields'])
            ? described['fields'].filter(isSchemaField)
            : []
        return {
            expression: described['expression'],
            fields,
            ...(described['jsonSchema'] !== undefined
                ? { jsonSchema: described['jsonSchema'] }
                : {}),
        }
    }

    if (isJsonSchema(described)) {
        return {
            expression: jsonSchemaType(described),
            fields: jsonSchemaFields(described),
            jsonSchema: described,
        }
    }

    return undefined
}

/** A rate limit as the doc shows it. */
export interface RouteDocRateLimit {
    windowMs: number
    maxRequests: number
}

/** Body size limit of one allowed content type. */
export interface RouteDocBodyLimit {
    kind: BodyKind
    maxBytes: number
}

/** A route of the doc. Only these fields are sent; the route's other properties stay inside. */
export interface RouteDocRoute {
    /**
     * The URL as declared. Without `contractPath` it is relative to the enclosing groups: the
     * full path is the API prefix, the group prefixes, then `url`. A route of a contract carries
     * its whole path here and in `contractPath`, the group prefix included: its full path is the
     * API prefix and `contractPath`, with no group prefix in between.
     */
    url: string
    /** `get`, `post`, `put`, `patch`, `del`, … for HTTP; `ws` for a WebSocket route. */
    method: string
    description?: string
    /** Set for a route declared through a contract: its whole path under the API prefix. */
    contractPath?: string
    middlewares: string[]
    rateLimit?: RouteDocRateLimit
    groupRateLimit?: RouteDocRateLimit
    /** Request body schema, from `validator.describe()`. */
    inputSchema?: SerializedArkSchema
    /** Query string schema, from `queryValidator.describe()`, apart from the body. */
    querySchema?: SerializedArkSchema
    /** Response schema, from an ArkType `ResponseSchema`. */
    outputSchema?: SerializedArkSchema
    /**
     * Body size limit per allowed content type (the limit depends on the request Content-Type,
     * not on the route). Only routes that read a body have it; `[]` means
     * `allowedContentTypes: []`: no body type is allowed.
     */
    bodyLimits?: RouteDocBodyLimit[]
}

/** A group of the doc: its routes and nested groups, in declaration order. */
export interface RouteDocGroup {
    prefix: string
    description?: string
    middlewares: string[]
    rateLimit?: RouteDocRateLimit
    group: RouteDocNode[]
}

export type RouteDocNode = RouteDocGroup | RouteDocRoute

/** Format version of the doc; raised only by an incompatible change (documentation/backend/routing.md). */
export const ROUTES_DOC_VERSION = 1

/** The body of `GET /<prefix>/doc/routes`. */
export interface RoutesDoc {
    version: typeof ROUTES_DOC_VERSION
    pathPrefix: string
    httpRoutes: RouteDocNode[]
    wsRoutes: RouteDocNode[]
}

function stringList(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : []
}

function rateLimitOf(value: unknown): RouteDocRateLimit | undefined {
    if (!isRecord(value)) return undefined
    const { windowMs, maxRequests } = value
    if (typeof windowMs !== 'number' || typeof maxRequests !== 'number') return undefined
    return { windowMs, maxRequests }
}

function optionalString(value: unknown): string | undefined {
    return typeof value === 'string' ? value : undefined
}

function serializeGroup(obj: Record<string, unknown>, group: unknown[]): RouteDocGroup {
    const description = optionalString(obj['description'])
    const rateLimit = rateLimitOf(obj['rateLimit'])
    return {
        prefix: optionalString(obj['prefix']) ?? '',
        ...(description !== undefined ? { description } : {}),
        middlewares: stringList(obj['middlewares']),
        ...(rateLimit !== undefined ? { rateLimit } : {}),
        group: serializeRoutes(group),
    }
}

// Same default as readAndParseBody; the route's own maxBodySize tightens every kind it accepts.
function bodyLimitsOf(obj: Record<string, unknown>): RouteDocBodyLimit[] {
    const allowed = (obj['allowedContentTypes'] as BodyKind[] | undefined) ?? ['json']
    const routeLimit = typeof obj['maxBodySize'] === 'number' ? obj['maxBodySize'] : undefined
    return allowed.map((kind) => ({ kind, maxBytes: resolveMaxBodySize(kind, routeLimit) }))
}

function serializeRoute(obj: Record<string, unknown>): RouteDocRoute {
    const { url, method } = obj
    // The router has checked every route at start; this only guards the contract.
    if (typeof url !== 'string' || typeof method !== 'string') {
        throw new TypeError('A route of the routes doc has no url or method')
    }
    const description = optionalString(obj['description'])
    const contractPath = optionalString(obj['contractPath'])
    const rateLimit = rateLimitOf(obj['rateLimit'])
    const groupRateLimit = rateLimitOf(obj['groupRateLimit'])
    // Validators are engine-neutral; describe() supplies the schema shown in the playground.
    const inputSchema = describeSchema(obj['validator'])
    const querySchema = describeSchema(obj['queryValidator'])
    const outputSchema = isArkType(obj['ResponseSchema'])
        ? serializeArkSchema(obj['ResponseSchema'])
        : undefined

    return {
        url,
        method,
        ...(description !== undefined ? { description } : {}),
        ...(contractPath !== undefined ? { contractPath } : {}),
        middlewares: stringList(obj['middlewares']),
        ...(rateLimit !== undefined ? { rateLimit } : {}),
        ...(groupRateLimit !== undefined ? { groupRateLimit } : {}),
        ...(inputSchema !== undefined ? { inputSchema } : {}),
        ...(querySchema !== undefined ? { querySchema } : {}),
        ...(outputSchema !== undefined ? { outputSchema } : {}),
        ...(isBodyMethod(method as Method) ? { bodyLimits: bodyLimitsOf(obj) } : {}),
    }
}

/**
 * Serializes a route table for the doc: each group and route is built from the fields of
 * RouteDocGroup / RouteDocRoute, so no other property of a route (its handler, its validators)
 * reaches the JSON. Groups nest without limit; an item that is not an object is skipped.
 */
export function serializeRoutes(routes: readonly unknown[]): RouteDocNode[] {
    return routes.flatMap((item: unknown): RouteDocNode[] => {
        if (!isRecord(item)) return []
        const group = item['group']
        return [Array.isArray(group) ? serializeGroup(item, group) : serializeRoute(item)]
    })
}

/** The whole body of `GET /<prefix>/doc/routes`. */
export function serializeRoutesDoc(
    httpRoutes: readonly unknown[],
    wsRoutes: readonly unknown[],
    pathPrefix: string,
): RoutesDoc {
    return {
        version: ROUTES_DOC_VERSION,
        pathPrefix,
        httpRoutes: serializeRoutes(httpRoutes),
        wsRoutes: serializeRoutes(wsRoutes),
    }
}
