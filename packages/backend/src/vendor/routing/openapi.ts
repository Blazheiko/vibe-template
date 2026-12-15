import type { SecuritySchemeId } from '#vendor/routing/middleware-doc.js'
import type { RouteDocNode, RouteDocRoute, RoutesDoc } from '#vendor/routing/serialize-routes.js'
import type { SerializedArkSchema } from '#vendor/utils/tooling/serialize-ark-schema.js'
import {
    PARAMETER_MAX_LENGTH,
    PARAMETER_PATTERN,
} from '#vendor/validation/checkers/parameter-checker.js'

// An OpenAPI 3.1 document built from the routes doc, the same result `GET /<prefix>/doc/routes`
// serves (serialize-routes.ts): nothing here reads a route object, so the document cannot say
// more or less than the doc. WebSocket routes are left out: OpenAPI has no form for them.
// The wire names of the security schemes (the session cookie, the CSRF header) and the error
// envelope are the application's, given in the options.

/** A JSON Schema (draft 2020-12, the dialect of OpenAPI 3.1). */
export type JsonSchema = Record<string, unknown> | boolean

export interface OpenApiOptions {
    readonly info: {
        readonly title: string
        readonly version: string
        readonly description?: string
    }
    /** The wire names of the security schemes. */
    readonly security: {
        /** The name of the session cookie. */
        readonly sessionCookie: string
        /** The name of the header that carries the CSRF token. */
        readonly csrfHeader: string
        /** What else a scheme asks of a client (the Origin a CSRF check compares, …). */
        readonly descriptions?: Partial<Record<SecuritySchemeId, string>>
    }
    /** The body of every error answer; a minimal envelope without it. */
    readonly errorSchema?: JsonSchema
}

export interface OpenApiParameter {
    name: string
    in: 'path' | 'query'
    required: boolean
    schema: JsonSchema
    description?: string
}

export interface OpenApiMediaType {
    schema: JsonSchema
}

export interface OpenApiResponse {
    description: string
    headers?: Record<string, { description: string; schema: JsonSchema }>
    content?: Record<string, OpenApiMediaType>
}

export interface OpenApiOperation {
    operationId: string
    summary?: string
    tags: string[]
    parameters?: OpenApiParameter[]
    requestBody?: { required: boolean; content: Record<string, OpenApiMediaType> }
    responses: Record<string, OpenApiResponse>
    security: Record<string, string[]>[]
    /** The middlewares the route runs, its groups' first, in order. */
    'x-middlewares': string[]
}

export type OpenApiMethod = 'get' | 'post' | 'put' | 'patch' | 'delete' | 'options'

export interface OpenApiDocument {
    openapi: '3.1.0'
    info: OpenApiOptions['info']
    paths: Record<string, Partial<Record<OpenApiMethod, OpenApiOperation>>>
    components: {
        schemas: { ErrorResponse: JsonSchema }
        securitySchemes: Record<
            SecuritySchemeId,
            { type: 'apiKey'; in: 'cookie' | 'header'; name: string; description: string }
        >
    }
}

/** The OpenAPI version this module writes. */
export const OPENAPI_VERSION = '3.1.0'

const ERROR_REF = { $ref: '#/components/schemas/ErrorResponse' }

const MINIMAL_ERROR_SCHEMA: JsonSchema = {
    type: 'object',
    required: ['status', 'code', 'message'],
    properties: {
        status: { const: 'error' },
        code: { type: 'string' },
        message: { type: 'string' },
    },
}

/** What the core accepts in a path parameter before the route runs (parameter-checker.ts). */
const PATH_PARAMETER_SCHEMA: JsonSchema = {
    type: 'string',
    maxLength: PARAMETER_MAX_LENGTH,
    pattern: PARAMETER_PATTERN.source,
}

const METHODS: Readonly<Record<string, OpenApiMethod>> = {
    get: 'get',
    post: 'post',
    put: 'put',
    patch: 'patch',
    del: 'delete',
    delete: 'delete',
    options: 'options',
}

/** The media type of each body kind of the core (http-request-handlers.ts). */
const MEDIA_TYPES: Readonly<Record<string, string>> = {
    json: 'application/json',
    multipart: 'multipart/form-data',
    urlencoded: 'application/x-www-form-urlencoded',
    text: 'text/plain',
    octet: 'application/octet-stream',
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * A schema of the doc as an OpenAPI Schema Object: `$schema` dropped (the document sets the
 * dialect). A schema without a JSON Schema form gives `{}`, which accepts anything: the doc
 * shows its expression, OpenAPI cannot say more.
 */
function schemaOf(schema: SerializedArkSchema | undefined): JsonSchema {
    const json = schema?.jsonSchema
    if (typeof json === 'boolean') return json
    if (!isRecord(json)) return {}
    const { $schema: _dialect, ...rest } = json
    return rest
}

/** The branches of a union, or the schema itself. */
function branchesOf(schema: JsonSchema): JsonSchema[] {
    return isRecord(schema) && Array.isArray(schema['anyOf'])
        ? (schema['anyOf'] as JsonSchema[])
        : [schema]
}

/** A branch whose `status` can only be `'error'`: the error envelope of a response schema. */
function isErrorBranch(schema: JsonSchema): boolean {
    if (!isRecord(schema) || !isRecord(schema['properties'])) return false
    const status = schema['properties']['status']
    if (!isRecord(status)) return false
    if (status['const'] === 'error') return true
    return (
        Array.isArray(status['enum']) &&
        status['enum'].length === 1 &&
        status['enum'][0] === 'error'
    )
}

/** The success answers of a response schema: its union without the error envelope. */
function successSchemaOf(schema: SerializedArkSchema | undefined): JsonSchema {
    const whole = schemaOf(schema)
    const branches = branchesOf(whole).filter((branch) => !isErrorBranch(branch))
    if (branches.length === branchesOf(whole).length) return whole
    if (branches.length === 1 && branches[0] !== undefined) return branches[0]
    return { ...(isRecord(whole) ? whole : {}), anyOf: branches }
}

function joinPath(parts: readonly string[]): string {
    const segments = parts.flatMap((part) => part.split('/')).filter((segment) => segment !== '')
    return `/${segments.join('/')}`
}

/** `/api/notifications/:id/read` → `/api/notifications/{id}/read`. */
function openApiPath(path: string): string {
    return path
        .split('/')
        .map((segment) => (segment.startsWith(':') ? `{${segment.slice(1)}}` : segment))
        .join('/')
}

function queryParametersOf(route: RouteDocRoute): OpenApiParameter[] {
    const query = route.querySchema
    if (query === undefined) return []
    const json = schemaOf(query)
    if (isRecord(json) && isRecord(json['properties'])) {
        const required = Array.isArray(json['required']) ? json['required'] : []
        return Object.entries(json['properties']).map(([name, schema]) => ({
            name,
            in: 'query',
            required: required.includes(name),
            schema: isRecord(schema) || typeof schema === 'boolean' ? schema : {},
        }))
    }
    // No JSON Schema form: the field summary still names every key; the value travels as text.
    return query.fields.map((field) => ({
        name: field.name,
        in: 'query',
        required: field.required,
        schema: { type: 'string' },
        description: field.type,
    }))
}

/**
 * Whether a client must send a body: a required file, or a body schema that `{}` does not
 * satisfy. A route without a body is read as `{}` (an empty form), so an empty object schema
 * is not required.
 */
function bodyRequired(fields: JsonSchema, files: readonly { required: boolean }[]): boolean {
    if (files.some((file) => file.required)) return true
    if (!isRecord(fields) || fields['type'] !== 'object') return Object.keys(fields).length > 0
    return Array.isArray(fields['required']) && fields['required'].length > 0
}

function requestBodyOf(route: RouteDocRoute): OpenApiOperation['requestBody'] {
    const files = route.files ?? []
    if (route.inputSchema === undefined && files.length === 0) return undefined
    const kinds = (route.bodyLimits ?? [{ kind: 'json' }]).map((limit) => limit.kind)
    const fields = schemaOf(route.inputSchema)
    const content: Record<string, OpenApiMediaType> = {}
    for (const kind of kinds) {
        const mediaType = MEDIA_TYPES[kind]
        if (mediaType === undefined) continue
        if (kind !== 'multipart') {
            content[mediaType] = { schema: fields }
            continue
        }
        // The text fields as the body schema checks them, plus one binary part per file.
        const base = isRecord(fields) ? fields : {}
        const properties = isRecord(base['properties']) ? base['properties'] : {}
        const required = Array.isArray(base['required']) ? (base['required'] as string[]) : []
        content[mediaType] = {
            schema: {
                ...base,
                type: 'object',
                properties: {
                    ...properties,
                    ...Object.fromEntries(
                        files.map(({ name }) => [
                            name,
                            { type: 'string', contentMediaType: 'application/octet-stream' },
                        ]),
                    ),
                },
                required: [
                    ...required,
                    ...files.filter((file) => file.required).map(({ name }) => name),
                ],
            },
        }
    }
    return { required: bodyRequired(fields, files), content }
}

function responsesOf(route: RouteDocRoute): Record<string, OpenApiResponse> {
    const responses: Record<string, OpenApiResponse> = {}
    for (const { status, description } of route.responses ?? [
        { status: 200, description: 'Success' },
    ]) {
        if (status >= 300 && status < 400) {
            // A redirect: the browser follows Location, the body is not part of the contract.
            responses[String(status)] = {
                description,
                headers: {
                    Location: { description: 'Where the browser goes', schema: { type: 'string' } },
                },
            }
            continue
        }
        const schema = status < 400 ? successSchemaOf(route.outputSchema) : ERROR_REF
        responses[String(status)] = {
            description,
            content: { 'application/json': { schema } },
        }
    }
    // What the handler itself answers on an error is not listed by status.
    responses['default'] = {
        description: 'Another error answered by the route',
        content: { 'application/json': { schema: ERROR_REF } },
    }
    return responses
}

function operationIdOf(method: OpenApiMethod, path: string, taken: Set<string>): string {
    // `:id` becomes `ById`, so `/x/:id` and `/x/id` never share an id.
    const parts = path
        .split('/')
        .map((segment) =>
            segment.startsWith(':')
                ? `By${segment.charAt(1).toUpperCase()}${segment.slice(2)}`
                : segment,
        )
        .map((segment) => segment.replace(/[^A-Za-z0-9]/g, ''))
    const base = [method, ...parts].filter((part) => part !== '').join('_')
    let id = base
    for (let n = 2; taken.has(id); n += 1) id = `${base}_${String(n)}`
    taken.add(id)
    return id
}

interface Walk {
    readonly prefixes: readonly string[]
    readonly middlewares: readonly string[]
}

/** Builds the OpenAPI 3.1 document of the HTTP routes of a routes doc. */
export function buildOpenApiDocument(doc: RoutesDoc, options: OpenApiOptions): OpenApiDocument {
    const paths: OpenApiDocument['paths'] = {}
    const operationIds = new Set<string>()

    const visit = (nodes: readonly RouteDocNode[], walk: Walk): void => {
        for (const node of nodes) {
            if ('group' in node) {
                visit(node.group, {
                    prefixes: [...walk.prefixes, node.prefix],
                    middlewares: [...walk.middlewares, ...node.middlewares],
                })
                continue
            }
            const method = METHODS[node.method]
            if (method === undefined) continue
            // A contract route names its whole path under the API prefix; another one is
            // relative to its groups (documentation/backend/routing.md, "Повний шлях").
            const relative = node.contractPath ?? joinPath([...walk.prefixes, node.url])
            const path = openApiPath(joinPath([doc.pathPrefix, relative]))
            const item = (paths[path] ??= {})
            if (item[method] !== undefined) {
                throw new Error(`OpenAPI: two routes for ${method.toUpperCase()} ${path}`)
            }
            const parameters: OpenApiParameter[] = [
                ...(node.pathParams ?? []).map((name) => ({
                    name,
                    in: 'path' as const,
                    required: true,
                    schema: PATH_PARAMETER_SCHEMA,
                })),
                ...queryParametersOf(node),
            ]
            const requestBody = requestBodyOf(node)
            const tag = relative.split('/').find((segment) => segment !== '') ?? 'root'
            item[method] = {
                operationId: operationIdOf(method, relative, operationIds),
                ...(node.description !== undefined ? { summary: node.description } : {}),
                tags: [tag],
                ...(parameters.length > 0 ? { parameters } : {}),
                ...(requestBody !== undefined ? { requestBody } : {}),
                responses: responsesOf(node),
                // All the schemes at once (one requirement object), or none.
                security:
                    node.security !== undefined
                        ? [Object.fromEntries(node.security.map((scheme) => [scheme, []]))]
                        : [],
                'x-middlewares': [...walk.middlewares, ...node.middlewares],
            }
        }
    }
    visit(doc.httpRoutes, { prefixes: [], middlewares: [] })

    return {
        openapi: OPENAPI_VERSION,
        info: options.info,
        paths,
        components: {
            schemas: { ErrorResponse: options.errorSchema ?? MINIMAL_ERROR_SCHEMA },
            securitySchemes: {
                sessionCookie: {
                    type: 'apiKey',
                    in: 'cookie',
                    name: options.security.sessionCookie,
                    description:
                        options.security.descriptions?.sessionCookie ??
                        'The session cookie the server sets (anonymous or signed in).',
                },
                csrfToken: {
                    type: 'apiKey',
                    in: 'header',
                    name: options.security.csrfHeader,
                    description:
                        options.security.descriptions?.csrfToken ??
                        'The CSRF token of the session, on unsafe methods.',
                },
            },
        },
    }
}
