import type { Type } from '@arktype/type'
import {
    serializeArkSchema,
    type SerializedArkSchema,
    type SerializedSchemaField,
} from '#vendor/utils/tooling/serialize-ark-schema.js'
import { resolveMaxBodySize, type BodyKind } from '#vendor/utils/network/http-request-handlers.js'
import { isBodyMethod } from '#vendor/routing/body-methods.js'
import { middlewareDocOf, type SecuritySchemeId } from '#vendor/routing/middleware-doc.js'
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

/** An HTTP status a route may answer with, and when. */
export interface RouteDocResponse {
    status: number
    description: string
}

/** A file field of a multipart route. */
export interface RouteDocFile {
    name: string
    required: boolean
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
    /** HTTP only: the success status when the route declares one other than 200 (201, 202, 302). */
    successStatus?: number
    /** HTTP only: the names of the `:name` segments of the full path, in order. */
    pathParams?: string[]
    /** HTTP only, multipart contract: the field names its files travel under, and which are required. */
    files?: RouteDocFile[]
    /**
     * HTTP only: the statuses the route may answer with, ascending. 200 is the success; the
     * others come from what the core does before the handler (path parameters, body, validation,
     * the global rate limit) and from the descriptions of the middlewares the route runs, its
     * groups' included (middleware-doc.ts). An error the handler itself answers is not listed.
     */
    responses?: RouteDocResponse[]
    /**
     * HTTP only: the security schemes a request needs, all of them, from the middlewares the
     * route runs (its groups' included). Absent when it needs none.
     */
    security?: SecuritySchemeId[]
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

/** The middlewares a route may name, by name: what the doc reads their descriptions from. */
export type DocMiddlewareMap = Readonly<Record<string, unknown>>

/** What a route inherits from the groups around it. */
interface GroupContext {
    readonly prefixes: readonly string[]
    readonly middlewares: readonly string[]
    readonly middlewareMap: DocMiddlewareMap
}

const ROOT_CONTEXT: GroupContext = { prefixes: [], middlewares: [], middlewareMap: {} }

function serializeGroup(
    obj: Record<string, unknown>,
    group: unknown[],
    context: GroupContext,
): RouteDocGroup {
    const description = optionalString(obj['description'])
    const rateLimit = rateLimitOf(obj['rateLimit'])
    const prefix = optionalString(obj['prefix']) ?? ''
    const middlewares = stringList(obj['middlewares'])
    return {
        prefix,
        ...(description !== undefined ? { description } : {}),
        middlewares,
        ...(rateLimit !== undefined ? { rateLimit } : {}),
        group: serializeNodes(group, {
            prefixes: [...context.prefixes, prefix],
            middlewares: [...context.middlewares, ...middlewares],
            middlewareMap: context.middlewareMap,
        }),
    }
}

// Same default as readAndParseBody; the route's own maxBodySize tightens every kind it accepts.
function bodyLimitsOf(obj: Record<string, unknown>): RouteDocBodyLimit[] {
    const allowed = (obj['allowedContentTypes'] as BodyKind[] | undefined) ?? ['json']
    const routeLimit = typeof obj['maxBodySize'] === 'number' ? obj['maxBodySize'] : undefined
    return allowed.map((kind) => ({ kind, maxBytes: resolveMaxBodySize(kind, routeLimit) }))
}

function filesOf(value: unknown): RouteDocFile[] {
    if (!Array.isArray(value)) return []
    return value.flatMap((item: unknown): RouteDocFile[] =>
        isRecord(item) && typeof item['name'] === 'string'
            ? [{ name: item['name'], required: item['required'] !== false }]
            : [],
    )
}

/** The `:name` segments of a path, as the router reads them (router.ts). */
function pathParamsOf(path: string): string[] {
    return path
        .split('/')
        .filter((segment) => segment.startsWith(':'))
        .map((segment) => segment.slice(1))
}

const SUCCESS_DESCRIPTIONS: Readonly<Record<number, string>> = {
    201: 'Created',
    202: 'Accepted',
    302: 'Redirect (Location header)',
}

function successDescription(status: number | undefined): string {
    return (status !== undefined ? SUCCESS_DESCRIPTIONS[status] : undefined) ?? 'Success'
}

/** A declared success status other than 200, or undefined. */
function successStatusOf(value: unknown): number | undefined {
    return typeof value === 'number' && value !== 200 ? value : undefined
}

const SECURITY_ORDER: readonly SecuritySchemeId[] = ['sessionCookie', 'csrfToken']

/** Statuses and security of an HTTP route, from the core's own steps and its middlewares. */
function accessOf(
    route: RouteDocRoute,
    obj: Record<string, unknown>,
    context: GroupContext,
): Pick<RouteDocRoute, 'responses' | 'security'> {
    const byStatus = new Map<number, string[]>()
    const add = ({ status, description }: RouteDocResponse): void => {
        const descriptions = byStatus.get(status) ?? []
        if (!descriptions.includes(description)) descriptions.push(description)
        byStatus.set(status, descriptions)
    }
    const security = new Set<SecuritySchemeId>()

    add({
        status: route.successStatus ?? 200,
        description: successDescription(route.successStatus),
    })
    // The core checks every `:name` value before the route runs (parameter-checker.ts).
    if (route.pathParams !== undefined) add({ status: 400, description: 'Invalid path parameter' })
    if (route.bodyLimits !== undefined) {
        add({ status: 400, description: 'Malformed body' })
        add({ status: 413, description: 'Body too large' })
        add({ status: 415, description: 'Content type not allowed' })
    }
    if (route.inputSchema !== undefined || route.querySchema !== undefined) {
        add({ status: 422, description: 'Validation failed' })
    }
    if (obj['signedInBeforeBody'] === true) {
        add({ status: 401, description: 'No signed-in session' })
        security.add('sessionCookie')
    }
    for (const name of [...context.middlewares, ...route.middlewares]) {
        const doc = middlewareDocOf(context.middlewareMap[name])
        if (doc === undefined) continue
        if (doc.methods !== undefined && !doc.methods.includes(route.method)) continue
        doc.responses
            ?.filter(({ unlessRoute }) => unlessRoute === undefined || obj[unlessRoute] !== true)
            .forEach(({ status, description }) => {
                add({ status, description })
            })
        doc.security?.forEach((scheme) => security.add(scheme))
    }
    // The global per-IP budget covers every API request, whatever the route declares.
    add({ status: 429, description: 'Rate limit exceeded' })

    const responses = [...byStatus.entries()]
        .sort(([a], [b]) => a - b)
        .map(([status, descriptions]) => ({ status, description: descriptions.join('; ') }))
    const schemes = SECURITY_ORDER.filter((scheme) => security.has(scheme))
    return { responses, ...(schemes.length > 0 ? { security: schemes } : {}) }
}

function serializeRoute(obj: Record<string, unknown>, context: GroupContext): RouteDocRoute {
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

    const route: RouteDocRoute = {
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
    if (method === 'ws') return route

    // A contract route names its whole path; another one is relative to its groups.
    const pathParams = pathParamsOf(contractPath ?? [...context.prefixes, url].join('/'))
    if (pathParams.length > 0) route.pathParams = pathParams
    const successStatus = successStatusOf(obj['successStatus'])
    if (successStatus !== undefined) route.successStatus = successStatus
    const files = filesOf(obj['multipartFiles'])
    if (files.length > 0) route.files = files
    return { ...route, ...accessOf(route, obj, context) }
}

function serializeNodes(routes: readonly unknown[], context: GroupContext): RouteDocNode[] {
    return routes.flatMap((item: unknown): RouteDocNode[] => {
        if (!isRecord(item)) return []
        const group = item['group']
        return [
            Array.isArray(group)
                ? serializeGroup(item, group, context)
                : serializeRoute(item, context),
        ]
    })
}

/**
 * Serializes a route table for the doc: each group and route is built from the fields of
 * RouteDocGroup / RouteDocRoute, so no other property of a route (its handler, its validators)
 * reaches the JSON. Groups nest without limit; an item that is not an object is skipped.
 * `middlewareMap` gives the middlewares the routes name, for the statuses and the security of
 * each route; without it only the core's own statuses are listed.
 */
export function serializeRoutes(
    routes: readonly unknown[],
    middlewareMap: DocMiddlewareMap = {},
): RouteDocNode[] {
    return serializeNodes(routes, { ...ROOT_CONTEXT, middlewareMap })
}

/** The middlewares of both transports, as `initServer` receives them. */
export interface DocMiddlewareMaps {
    readonly http?: DocMiddlewareMap
    readonly ws?: DocMiddlewareMap
}

/** The whole body of `GET /<prefix>/doc/routes`. */
export function serializeRoutesDoc(
    httpRoutes: readonly unknown[],
    wsRoutes: readonly unknown[],
    pathPrefix: string,
    middlewares: DocMiddlewareMaps = {},
): RoutesDoc {
    return {
        version: ROUTES_DOC_VERSION,
        pathPrefix,
        httpRoutes: serializeRoutes(httpRoutes, middlewares.http),
        wsRoutes: serializeRoutes(wsRoutes, middlewares.ws),
    }
}
