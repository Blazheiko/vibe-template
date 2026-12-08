import { type } from '@arktype/type'
import { describe, expect, it, vi } from 'vitest'

import type { RouteItem } from '#vendor/types/types.js'

// docs/adr/0005-route-contracts.md, 0006: a route of the application is declared through its
// contract and nothing else. An HTTP route names its schemas next to it
// (`defineRoute({ contract, schemas, handler })`); there is no HTTP schema registry. A WS route
// takes its schemas from the WS registry (`defineWsRoute`, until Ф2 step 4). A route added with
// `defineRawRoute` (or by hand) has no contract path, and this test names it.

vi.mock('#logger', () => ({
    default: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))
vi.mock('#vendor/utils/logger.js', () => ({
    default: {
        error: vi.fn(),
        warn: vi.fn(),
        info: vi.fn(),
        debug: vi.fn(),
        child: vi.fn(() => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() })),
    },
}))
// The real route list imports every controller; keep the data layer offline.
vi.mock('#database/db.js', () => ({ db: {}, pool: {} }))
vi.mock('#database/redis.js', () => ({ default: {}, redisHealth: {}, withRedis: vi.fn() }))
vi.stubEnv('APP_KEY', 'a'.repeat(32))

const { default: httpRoutes } = await import('./http-routes.js')
const { default: wsRoutes } = await import('./ws-routes.js')
const { contractSchemaRegistry } = await import('./contract-schemas/index.js')
const { defineRawRoute } = await import('#app/routing/define-raw-route.js')
const { defineRoute, hasLocalSchemas } = await import('#app/routing/contract-route.js')
const { defineRawWsRoute } = await import('#app/routing/define-ws-route.js')

const BODY_METHODS = new Set(['post', 'put', 'patch'])
type Registry = Readonly<Record<string, unknown>>
const registry: Registry = contractSchemaRegistry

/** The routes of a route list, groups opened (the router does not keep `contractPath`). */
const flatten = (routes: readonly unknown[]): RouteItem[] =>
    routes.flatMap((item) =>
        typeof item === 'object' && item !== null && 'group' in item
            ? flatten((item as { group: readonly unknown[] }).group)
            : [item as RouteItem],
    )

const keyOf = (route: RouteItem): string => `${route.method} ${String(route.contractPath)}`

/**
 * What is wrong with each route of a route list, as `METHOD url: reason`. `against` is the WS
 * registry the routes are checked with (the application's unless a test passes another).
 */
const contractProblems = (routes: readonly unknown[], against: Registry = registry): string[] =>
    flatten(routes).flatMap((route) => {
        const name = `${route.method.toUpperCase()} ${route.url}`
        if (route.contractPath === undefined) return [`${name}: declared without a contract`]
        const problems: string[] = []
        // The schemas come from one place. An HTTP route names them itself (`defineRoute` of
        // app/routing/contract-route.ts) and has no registry entry: an entry next to it is a
        // declaration twice, even with the same schema objects, and would drift unseen. A WS
        // route takes them from its registry entry.
        const inRegistry = keyOf(route) in against
        if (route.method === 'ws') {
            if (!inRegistry) problems.push(`${name}: no entry in the WS schema registry`)
        } else {
            if (inRegistry) problems.push(`${name}: an HTTP route with a schema registry entry`)
            if (!hasLocalSchemas(route)) problems.push(`${name}: no schemas next to the route`)
        }
        if (BODY_METHODS.has(route.method) && route.validator === undefined) {
            problems.push(`${name}: a body method without a body schema`)
        }
        if (route.ResponseSchema === undefined) problems.push(`${name}: no response schema`)
        return problems
    })

describe('every route of the application has a contract', () => {
    it('http-routes.ts: a contract, a response schema, a body schema where there is a body', () => {
        expect(contractProblems(httpRoutes)).toEqual([])
    })

    // A duplicate is not lost in a Set. Two contracts with one `<method> <path>` would
    // share one registry entry and one route; two routes with one key would shadow each other.
    it('every contract of shared/contracts has its own method and path, and one route', async () => {
        const exported: unknown[] = Object.values(await import('shared/contracts'))
        const groups = exported.filter(
            // A group: an object of contracts, each `{ method, path }` at run time.
            (value): value is Record<string, { method: string; path: string }> =>
                typeof value === 'object' &&
                value !== null &&
                Object.values(value).every(
                    (item: unknown) =>
                        typeof item === 'object' &&
                        item !== null &&
                        typeof (item as { method?: unknown }).method === 'string' &&
                        typeof (item as { path?: unknown }).path === 'string',
                ),
        )
        const keys = groups.flatMap((group) =>
            Object.values(group).map((c) => `${c.method} ${c.path}`),
        )
        expect(keys.length).toBeGreaterThan(0)
        expect(keys.filter((key, index) => keys.indexOf(key) !== index)).toEqual([])
        const routes = [...flatten(httpRoutes), ...flatten(wsRoutes)].map(keyOf)
        expect([...keys].sort()).toEqual([...routes].sort())
    })

    it('no two routes share a method and path', () => {
        const keys = [...flatten(httpRoutes), ...flatten(wsRoutes)].map(keyOf)
        expect(keys.filter((key, index) => keys.indexOf(key) !== index)).toEqual([])
    })

    it('the registry has no entry without a route', () => {
        const declared = new Set([...flatten(httpRoutes), ...flatten(wsRoutes)].map(keyOf))
        expect(Object.keys(registry).filter((key) => !declared.has(key))).toEqual([])
    })

    // The HTTP registry is gone (ADR 0005, addendum 2026-12-08): what is left holds WS events.
    it('the schema registry holds WS contracts only', () => {
        expect(Object.keys(registry).length).toBeGreaterThan(0)
        expect(Object.keys(registry).filter((key) => !key.startsWith('ws '))).toEqual([])
    })

    it('every HTTP route names its schemas next to it', () => {
        const http = flatten(httpRoutes)
        expect(http.length).toBeGreaterThan(0)
        expect(http.filter((route) => !hasLocalSchemas(route)).map(keyOf)).toEqual([])
    })

    // An HTTP entry put back in the registry next to a route that names its schemas, even the
    // very schema objects of the route: comparing schema objects would not see it.
    it('names an HTTP route that also has a registry entry, same objects', () => {
        const route = flatten(httpRoutes)[0]!
        const key = keyOf(route)
        const withEntry: Registry = { ...registry, [key]: { response: route.ResponseSchema } }

        expect(contractProblems(httpRoutes, withEntry)).toEqual([
            `${route.method.toUpperCase()} ${route.url}: an HTTP route with a schema registry entry`,
        ])
    })

    it('names a contract route built by hand, without schemas next to it', () => {
        const local = flatten(httpRoutes).find(hasLocalSchemas)!
        const byHand = { ...local, url: '/by-hand', contractPath: '/by-hand' }

        expect(contractProblems([byHand])).toEqual([
            `${byHand.method.toUpperCase()} /by-hand: no schemas next to the route`,
        ])
    })

    it('names a route with its schemas next to it but without a response schema', () => {
        const local = defineRoute({
            contract: { method: 'get', path: '/fresh', kind: 'json' },
            schemas: { response: type({ status: "'success'" }) },
            handler: () => ({ status: 'success' }),
        } as never)
        local.ResponseSchema = undefined

        expect(contractProblems([local])).toEqual(['GET /fresh: no response schema'])
    })

    it('names a route added without a contract', () => {
        const raw = defineRawRoute({
            url: '/notes',
            method: 'get',
            handler: () => ({ status: 'ok' }),
        })

        expect(contractProblems([...httpRoutes, { group: [raw], prefix: 'main' }])).toEqual([
            'GET /notes: declared without a contract',
        ])
    })
})

// feat-181 (ADR 0006): the same for the WS routes.
describe('every WS route of the application has a contract', () => {
    it('ws-routes.ts: a contract, a response schema', () => {
        expect(contractProblems(wsRoutes)).toEqual([])
    })

    it('names a WS route whose contract has no registry entry', () => {
        const route = flatten(wsRoutes)[0]!
        const { [keyOf(route)]: _left, ...without } = registry

        expect(contractProblems(wsRoutes, without)).toEqual([
            `WS ${route.url}: no entry in the WS schema registry`,
        ])
    })

    it('names a WS route added without a contract', () => {
        const raw = defineRawWsRoute({ url: 'echo', handler: () => ({ status: 'ok' }) })

        expect(contractProblems([...wsRoutes, { group: [raw], prefix: 'support' }])).toEqual([
            'WS echo: declared without a contract',
        ])
    })
})
