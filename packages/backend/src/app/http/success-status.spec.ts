import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it, vi } from 'vitest'

// A handler that answers a success status other than 200 (201, 202, a 302 redirect) sets it
// itself (`responseData.status = …`); its route declares the same `successStatus`, which the
// routes doc and OpenAPI list in place of 200. The sources are scanned for every such
// assignment, so a new one without its declaration (or a declaration without its handler) fails.

vi.mock('#database/db.js', () => ({ db: {}, pool: {} }))
vi.mock('#database/redis.js', () => ({
    default: {},
    redisHealth: {},
    withRedis: vi.fn(),
    connectMainRedis: vi.fn(),
}))
vi.stubEnv('APP_KEY', 'a'.repeat(32))

const { appOpenApiDocument } = await import('./openapi-document.js')

const APP_ROOT = path.resolve(import.meta.dirname, '..')

/**
 * Every assignment of a non-200 success status in the application, by file, and the operations
 * (`METHOD /path` under the API prefix) whose handlers make it.
 */
const DECLARED: readonly { file: string; status: number; operations: readonly string[] }[] = [
    {
        file: 'features/oauth/oauth-controller.ts',
        status: 302,
        operations: [
            'get /api/auth/oauth/{provider}/redirect',
            'get /api/auth/oauth/{provider}/callback',
        ],
    },
    {
        file: 'features/support/support-controller.ts',
        status: 302,
        operations: ['get /api/support/screenshot/{articleId}'],
    },
    {
        file: 'features/support/admin-knowledge-base-controller.ts',
        status: 201,
        operations: ['post /api/admin/knowledge-base'],
    },
    {
        file: 'features/support/admin-knowledge-base-controller.ts',
        status: 202,
        operations: ['post /api/admin/knowledge-base/init'],
    },
]

function sourceFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) return sourceFiles(full)
        return entry.name.endsWith('.ts') && !/\.(spec|test)\.ts$/.test(entry.name) ? [full] : []
    })
}

/** `file status` for each assignment of a 2xx or 3xx status other than 200. */
function assignedStatuses(): string[] {
    const found = new Set<string>()
    for (const file of sourceFiles(APP_ROOT)) {
        const text = readFileSync(file, 'utf8')
        for (const match of text.matchAll(/\bresponseData\.status\s*=\s*([23]\d\d)\b/g)) {
            if (match[1] === '200') continue
            found.add(
                `${path.relative(APP_ROOT, file).split(path.sep).join('/')} ${match[1] ?? ''}`,
            )
        }
    }
    return [...found].sort()
}

const document = appOpenApiDocument()
const operations = Object.entries(document.paths).flatMap(([route, item]) =>
    Object.entries(item).map(([method, operation]) => ({
        key: `${method} ${route}`,
        statuses: Object.keys(operation.responses),
    })),
)

describe('success statuses other than 200', () => {
    it('every non-200 success status a handler sets is in the table', () => {
        expect(assignedStatuses()).toEqual(
            [...new Set(DECLARED.map(({ file, status }) => `${file} ${String(status)}`))].sort(),
        )
    })

    it('each of those routes lists its status in place of 200', () => {
        for (const { status, operations: keys } of DECLARED) {
            for (const key of keys) {
                const operation = operations.find((candidate) => candidate.key === key)
                expect(operation, key).toBeDefined()
                expect(operation?.statuses, key).toContain(String(status))
                expect(operation?.statuses, key).not.toContain('200')
            }
        }
    })

    it('no other route declares one', () => {
        const declared = new Set(DECLARED.flatMap(({ operations: keys }) => keys))
        const others = operations.filter(
            ({ key, statuses }) =>
                !declared.has(key) && ['201', '202', '302'].some((s) => statuses.includes(s)),
        )
        expect(others.map(({ key }) => key)).toEqual([])
    })

    it('a redirect has a Location header and no body schema', () => {
        const redirect =
            document.paths['/api/auth/oauth/{provider}/callback']?.get?.responses['302']
        expect(redirect?.headers?.['Location']).toBeDefined()
        expect(redirect?.content).toBeUndefined()
    })
})
