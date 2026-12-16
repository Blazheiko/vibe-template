import { moduleInstalled } from '../../test-support/modules.js'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import type { RouteDocNode, RouteDocRoute } from '#vendor/routing/serialize-routes.js'
import type * as ContractRouteModule from './contract-route.js'

// A handler that answers a success status other than 200 (201, 202, a 302 redirect) sets it
// itself (`responseData.status = …`); its route declares the same `successStatus`, which the
// routes doc and OpenAPI list in place of 200. Nothing here is kept by hand: the route helpers
// are wrapped to record each route with its own handler (the one `fromResult` adapts, before
// `defineAuthenticatedRoute` wraps it), each handler is traced to the module that exports it,
// and the sources are scanned for the assignments. A status set without its declaration, or a
// declaration without its handler, fails.
//
// The rule it enforces: a handler assigns its non-200 success status as a literal
// (`responseData.status = 201`) in its own body. Known limits: a status set through a helper
// (the error redirect `redirectToError` of oauth-controller.ts), a variable or a constant is
// not seen by the per-handler checks; the per-module check still sees a literal anywhere in a
// module, but only asks that some route of that module declares it.

interface RecordedRoute {
    method: string
    path: string
    handler: unknown
    successStatus: number | undefined
}

const recorded = vi.hoisted((): RecordedRoute[] => [])

vi.mock('#app/http/contract-route.js', async (importOriginal) => {
    const actual = await importOriginal<typeof ContractRouteModule>()
    // The handler a `fromResult` adapter calls, by the adapter.
    const adapted = new WeakMap<object, unknown>()
    const fromResult: typeof actual.fromResult = (handler) => {
        const adapter = actual.fromResult(handler)
        adapted.set(adapter, handler)
        return adapter
    }
    const record = (config: {
        contract: { method: string; path: string }
        handler: unknown
        successStatus?: number | undefined
    }): void => {
        recorded.push({
            method: config.contract.method,
            path: config.contract.path,
            handler:
                typeof config.handler === 'function'
                    ? (adapted.get(config.handler) ?? config.handler)
                    : config.handler,
            successStatus: config.successStatus,
        })
    }
    const defineRoute: typeof actual.defineRoute = (config) => {
        record(config)
        return actual.defineRoute(config)
    }
    const defineAuthenticatedRoute: typeof actual.defineAuthenticatedRoute = (config) => {
        record(config)
        return actual.defineAuthenticatedRoute(config)
    }
    return { ...actual, fromResult, defineRoute, defineAuthenticatedRoute }
})
vi.mock('#database/db.js', () => ({ db: {}, pool: {} }))
vi.mock('#database/redis.js', () => ({
    default: {},
    redisHealth: {},
    withRedis: vi.fn(),
    connectMainRedis: vi.fn(),
}))
vi.stubEnv('APP_KEY', 'a'.repeat(32))

const { appOpenApiDocument } = await import('./openapi-document.js')
const { serializeRoutesDoc } = await import('#vendor/routing/serialize-routes.js')
const { default: httpRoutes } = await import('./http-routes.js')
const { default: wsRoutes } = await import('./ws-routes.js')
const { appMiddlewares } = await import('./kernel.js')
const { default: appConfig } = await import('#config/app.js')

const APP_ROOT = path.resolve(import.meta.dirname, '..')
const STATUS_ASSIGNMENT = /\bresponseData\.status\s*=\s*([23]\d\d)\b/g

function sourceFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) return sourceFiles(full)
        return entry.name.endsWith('.ts') && !/\.(spec|test)\.ts$/.test(entry.name) ? [full] : []
    })
}

/** The 2xx/3xx statuses other than 200 a text assigns to `responseData.status`. */
function statusesIn(text: string): number[] {
    const statuses = [...text.matchAll(STATUS_ASSIGNMENT)].map((match) => Number(match[1]))
    return [...new Set(statuses)].filter((status) => status !== 200).sort()
}

/** Each application source that assigns one, by path under app/, with its statuses. */
const assigningFiles = sourceFiles(APP_ROOT)
    .map((file) => ({
        file,
        relative: path.relative(APP_ROOT, file).split(path.sep).join('/'),
        statuses: statusesIn(readFileSync(file, 'utf8')),
    }))
    .filter(({ statuses }) => statuses.length > 0)

/** Every function a module exports, directly or as a method of an exported object. */
function exportedFunctions(module: Record<string, unknown>): unknown[] {
    return Object.values(module).flatMap((value): unknown[] => {
        if (typeof value === 'function') return [value]
        if (typeof value === 'object' && value !== null) {
            return Object.values(value).filter((member) => typeof member === 'function')
        }
        return []
    })
}

/** The module (path under app/) that exports a handler, for the modules that assign a status. */
const handlerFile = new Map<unknown, string>()
for (const { file, relative } of assigningFiles) {
    const module = (await import(file)) as Record<string, unknown>
    for (const fn of exportedFunctions(module)) handlerFile.set(fn, relative)
}

function flattenRoutes(nodes: readonly RouteDocNode[]): RouteDocRoute[] {
    return nodes.flatMap((node) => ('group' in node ? flattenRoutes(node.group) : [node]))
}

const docRoutes = flattenRoutes(
    serializeRoutesDoc(httpRoutes, wsRoutes, appConfig.pathPrefix, appMiddlewares).httpRoutes,
)
const document = appOpenApiDocument()

/** The OpenAPI path of a contract path: under the API prefix, `:name` as `{name}`. */
function openApiPathOf(contractPath: string): string {
    const segments = [appConfig.pathPrefix, contractPath]
        .flatMap((part) => part.split('/'))
        .filter((segment) => segment !== '')
        .map((segment) => (segment.startsWith(':') ? `{${segment.slice(1)}}` : segment))
    return `/${segments.join('/')}`
}

/** The response statuses of the OpenAPI operation of a contract route. */
function operationStatuses(method: string, contractPath: string): string[] {
    const item: Record<string, { responses: object } | undefined> | undefined =
        document.paths[openApiPathOf(contractPath)]
    const operation = item?.[method === 'del' ? 'delete' : method]
    return Object.keys(operation?.responses ?? {})
}

const declaring = recorded.filter((route) => route.successStatus !== undefined)
const keyOf = ({ method, path: route }: RecordedRoute): string => `${method} ${route}`

const MODULES_WITH_STATUS = ['oauth', 'support']

describe('success statuses other than 200', () => {
    it('the recorded routes declare what the route table serializes', () => {
        const fromHelpers = declaring
            .map((route) => `${keyOf(route)} ${String(route.successStatus)}`)
            .sort()
        const fromDoc = docRoutes
            .filter((route) => route.successStatus !== undefined)
            .map(
                (route) =>
                    `${route.method} ${route.contractPath ?? route.url} ${String(route.successStatus)}`,
            )
            .sort()
        // The oauth and support modules declare these routes: a base project has none.
        expect(fromHelpers.length > 0).toBe(MODULES_WITH_STATUS.some(moduleInstalled))
        expect(fromHelpers).toEqual(fromDoc)
    })

    it('every non-200 success status a module sets is declared by a route of its handlers', () => {
        const missing = assigningFiles.flatMap(({ relative, statuses }) =>
            statuses
                .filter(
                    (status) =>
                        !declaring.some(
                            (route) =>
                                handlerFile.get(route.handler) === relative &&
                                route.successStatus === status,
                        ),
                )
                .map((status) => `${relative} ${String(status)}`),
        )
        expect(missing).toEqual([])
    })

    it('a handler sets no non-200 success status its route does not declare', () => {
        const undeclared = recorded.flatMap((route) =>
            statusesIn(String(route.handler))
                .filter((status) => status !== route.successStatus)
                .map((status) => `${keyOf(route)} ${String(status)}`),
        )
        expect(undeclared).toEqual([])
    })

    it('a declared status is set by the handler of its route', () => {
        const unset = declaring
            .filter((route) => {
                const statuses = statusesIn(String(route.handler))
                return route.successStatus === undefined || !statuses.includes(route.successStatus)
            })
            .map(keyOf)
        expect(unset).toEqual([])
    })

    it('each declared status replaces 200 in its OpenAPI operation', () => {
        for (const route of declaring) {
            const statuses = operationStatuses(route.method, route.path)
            expect(statuses, keyOf(route)).toContain(String(route.successStatus))
            expect(statuses, keyOf(route)).not.toContain('200')
        }
    })

    it('no other OpenAPI operation lists 201, 202 or 302', () => {
        const declared = new Set(
            declaring.map(
                (route) =>
                    `${route.method === 'del' ? 'delete' : route.method} ${openApiPathOf(route.path)}`,
            ),
        )
        const others = Object.entries(document.paths).flatMap(([route, item]) =>
            Object.entries(item)
                .filter(
                    ([method, operation]) =>
                        !declared.has(`${method} ${route}`) &&
                        ['201', '202', '302'].some((status) => status in operation.responses),
                )
                .map(([method]) => `${method} ${route}`),
        )
        expect(others).toEqual([])
    })

    it.runIf(moduleInstalled('oauth'))(
        'a redirect has a Location header and no body schema',
        () => {
            const redirect =
                document.paths['/api/auth/oauth/{provider}/callback']?.get?.responses['302']
            expect(redirect?.headers?.['Location']).toBeDefined()
            expect(redirect?.content).toBeUndefined()
        },
    )
})
