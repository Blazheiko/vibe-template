import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { type } from '@arktype/type'
import { describe, expect, it, vi } from 'vitest'

import type { RouteItem } from '#vendor/types/types.js'
import { absentModuleContractKeys } from '../../test-support/modules.js'

// docs/adr/0005-route-contracts.md, 0006: a route of the application is declared through its
// contract and nothing else, with its schemas next to it: `defineRoute({ contract, schemas,
// handler })` for HTTP, `defineWsRoute({ contract, schemas, handler })` for WS. There is no schema
// registry. A route added with `defineRawRoute` / `defineRawWsRoute` (or by hand) has no contract
// path or no schemas of its own, and this test names it.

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
const { defineRawRoute } = await import('#vendor/routing/define-raw-route.js')
const { defineRoute, defineWsRoute, hasLocalSchemas } =
    await import('#app/routing/contract-route.js')
const { defineRawWsRoute } = await import('#vendor/routing/define-ws-route.js')

const BODY_METHODS = new Set(['post', 'put', 'patch'])

/** The routes of a route list, groups opened (the router does not keep `contractPath`). */
const flatten = (routes: readonly unknown[]): RouteItem[] =>
    routes.flatMap((item) =>
        typeof item === 'object' && item !== null && 'group' in item
            ? flatten((item as { group: readonly unknown[] }).group)
            : [item as RouteItem],
    )

const keyOf = (route: RouteItem): string => `${route.method} ${String(route.contractPath)}`

/** What is wrong with each route of a route list, as `METHOD url: reason`. */
const contractProblems = (routes: readonly unknown[]): string[] =>
    flatten(routes).flatMap((route) => {
        const name = `${route.method.toUpperCase()} ${route.url}`
        if (route.contractPath === undefined) return [`${name}: declared without a contract`]
        const problems: string[] = []
        // The schemas come from one place: the route names them itself (`defineRoute` /
        // `defineWsRoute` of app/routing/contract-route.ts). A route assembled by hand with a
        // contract path has schemas nobody checked against its contract.
        if (!hasLocalSchemas(route)) problems.push(`${name}: no schemas next to the route`)
        if (BODY_METHODS.has(route.method) && route.validator === undefined) {
            problems.push(`${name}: a body method without a body schema`)
        }
        if (route.ResponseSchema === undefined) problems.push(`${name}: no response schema`)
        return problems
    })

/** The keys that appear more than once: a duplicate is not lost in a Set. */
const duplicates = (keys: readonly string[]): string[] =>
    keys.filter((key, index) => keys.indexOf(key) !== index)

/** The feature folders of shared (shared/src/features/<name>/), each with its contract.ts. */
const SHARED_FEATURES = new URL('../../../../shared/src/features/', import.meta.url)

/**
 * The contract modules: shared/contracts and the contract.ts of every feature folder of shared
 * (imported as shared/features/<name>/contract, with no index to list them in).
 */
/** The feature folders of `dir` that hold a contract.ts; none when `dir` does not exist. */
const featureContractNames = (dir: URL): string[] =>
    existsSync(dir)
        ? readdirSync(dir)
              .filter((name) => existsSync(new URL(`${name}/contract.ts`, dir)))
              .sort()
        : []

const contractModules = async (): Promise<unknown[]> => {
    const features = featureContractNames(SHARED_FEATURES)
    return [
        await import('shared/contracts'),
        ...(await Promise.all(
            features.map(
                async (name) => (await import(`shared/features/${name}/contract`)) as unknown,
            ),
        )),
    ]
}

/**
 * The contracts of shared/contracts and of the feature folders, as `<method> <path>`, without
 * those of a module this tree does not have.
 */
const contractKeys = async (): Promise<string[]> => {
    const exported: unknown[] = (await contractModules()).flatMap((module) =>
        Object.values(module as Record<string, unknown>),
    )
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
    // A module that is not installed leaves its contracts in shared, without a route.
    const absent = absentModuleContractKeys()
    return groups
        .flatMap((group) => Object.values(group).map((c) => `${c.method} ${c.path}`))
        .filter((key) => !absent.includes(key))
}

/** Contracts without a route and routes without a contract, each as its key. */
const coverage = (contracts: readonly string[], routes: readonly RouteItem[]) => {
    const routed = routes.map(keyOf)
    return {
        unrouted: contracts.filter((key) => !routed.includes(key)),
        unknown: routed.filter((key) => !contracts.includes(key)),
        twice: duplicates(routed),
    }
}

describe('every route of the application has a contract', () => {
    it('http-routes.ts: a contract, schemas next to it, a response schema, a body schema where there is a body', () => {
        expect(contractProblems(httpRoutes)).toEqual([])
    })

    // Two contracts with one `<method> <path>` would share one route; two routes with one key
    // would shadow each other.
    it('every contract of shared has its own method and path, and exactly one route', async () => {
        const keys = await contractKeys()
        expect(keys.length).toBeGreaterThan(0)
        expect(duplicates(keys)).toEqual([])
        expect(coverage(keys, [...flatten(httpRoutes), ...flatten(wsRoutes)])).toEqual({
            unrouted: [],
            unknown: [],
            twice: [],
        })
    })

    // The committed tree may have no feature folder in shared yet: the discovery is shown here.
    it('finds the contract of every feature folder of shared, and only those', () => {
        const root = mkdtempSync(join(tmpdir(), 'shared-features-'))
        try {
            mkdirSync(join(root, 'notes'))
            writeFileSync(join(root, 'notes', 'contract.ts'), 'export const noteContracts = {}\n')
            mkdirSync(join(root, 'drafts'))
            writeFileSync(join(root, 'drafts', 'schemas.ts'), 'export {}\n')
            const dir = pathToFileURL(`${root}/`)

            expect(featureContractNames(dir)).toEqual(['notes'])
            expect(featureContractNames(new URL('missing/', dir))).toEqual([])
        } finally {
            rmSync(root, { recursive: true, force: true })
        }
    })

    it('no two routes share a method and path', () => {
        expect(duplicates([...flatten(httpRoutes), ...flatten(wsRoutes)].map(keyOf))).toEqual([])
    })

    it('every route names its schemas next to it', () => {
        const all = [...flatten(httpRoutes), ...flatten(wsRoutes)]
        expect(all.length).toBeGreaterThan(0)
        expect(all.filter((route) => !hasLocalSchemas(route)).map(keyOf)).toEqual([])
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

// feat-181, feat-387 (ADR 0006): the same for the WS routes, with their schemas next to them.
describe('every WS route of the application has a contract', () => {
    it('ws-routes.ts: a contract, schemas next to it, a response schema', () => {
        expect(flatten(wsRoutes).length).toBeGreaterThan(0)
        expect(contractProblems(wsRoutes)).toEqual([])
    })

    it('every WS contract of shared/contracts has exactly one WS route', async () => {
        const wsKeys = (await contractKeys()).filter((key) => key.startsWith('ws '))
        expect(wsKeys.length).toBeGreaterThan(0)
        expect(coverage(wsKeys, flatten(wsRoutes))).toEqual({
            unrouted: [],
            unknown: [],
            twice: [],
        })
    })

    it('names a WS contract left without a route, and one routed twice', async () => {
        const wsKeys = (await contractKeys()).filter((key) => key.startsWith('ws '))
        const [first, ...rest] = flatten(wsRoutes)

        expect(coverage(wsKeys, rest).unrouted).toEqual([keyOf(first!)])
        expect(coverage(wsKeys, [first!, ...rest, first!]).twice).toEqual([keyOf(first!)])
        expect(duplicates([first!, ...rest, first!].map(keyOf))).toEqual([keyOf(first!)])
    })

    it('names a WS route built by hand from a contract, without schemas next to it', () => {
        const route = flatten(wsRoutes)[0]!
        const byHand = { ...route }

        expect(contractProblems([byHand])).toEqual([
            `WS ${route.url}: no schemas next to the route`,
        ])
    })

    it('names a WS route with its schemas next to it but without a response schema', () => {
        const local = defineWsRoute({
            contract: { method: 'ws', path: '/notes/fresh', kind: 'ws' },
            schemas: { response: type({ status: "'success'" }) },
            handler: () => ({ status: 'success' }),
        } as never)
        local.ResponseSchema = undefined

        expect(contractProblems([local])).toEqual(['WS /notes/fresh: no response schema'])
    })

    it('names a WS route added without a contract', () => {
        const raw = defineRawWsRoute({ url: 'echo', handler: () => ({ status: 'ok' }) })

        expect(contractProblems([...wsRoutes, { group: [raw], prefix: 'support' }])).toEqual([
            'WS echo: declared without a contract',
        ])
    })
})
