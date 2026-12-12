import { existsSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

import {
    extractFromText,
    extractImports,
    extractTestFromText,
    MODULES_DIR,
    resolveFrom,
    srcDir,
} from './import-graph.js'

// The collector of import-graph.ts on source text: every import form, its names, its
// type-onlyness, and a name handed out again without `from`.

/**
 * The fixtures below resolve into files of the `ai` and `support` modules; a project without
 * those modules skips them. Mirrors the manifest-based gate of layering.spec.ts: a manifest's name
 * is the name of its folder (scripts/modules.mjs).
 */
const HAS_SAMPLE_MODULES = ['ai', 'support'].every((name) =>
    existsSync(join(MODULES_DIR, name, 'module.json')),
)

describe('import graph', () => {
    it('reads the modules a spec names to the test runner, literal specifiers only', () => {
        const spec = 'vendor/utils/logger.spec.ts'
        const found = extractTestFromText(spec, [
            "import { describe } from 'vitest'",
            "vi.mock('#app/http/http-routes.js', () => ({ default: [] }))",
            'vi.mock(`#app/http/ws-routes.js`)',
            "const real = await vi.importActual<typeof import('#config/app.js')>('#config/app.js')",
            "vi.doMock('./logger.js')",
            "vi.mock(import('#config/csp.js'))",
            'const name = "#config/redis.js"',
            'vi.mock(name)',
            'vi.mock(`#config/${name}`)',
            'vi.mock(resolveTarget(), () => ({}))',
        ])
        expect(
            found.edges
                .filter((edge) => edge.kind === 'mock')
                .map((edge) => [edge.specifier, edge.to]),
        ).toEqual([
            ['#app/http/http-routes.js', 'app/http/http-routes.ts'],
            ['#app/http/ws-routes.js', 'app/http/ws-routes.ts'],
            ['#config/app.js', 'config/app.ts'],
            ['./logger.js', 'vendor/utils/logger.ts'],
        ])
        // `vi.mock(import('…'))` is a dynamic edge; any other non-literal specifier, a call
        // included, is reported.
        expect(found.edges.filter((edge) => edge.kind === 'dynamic').map((e) => e.to)).toEqual([
            'config/csp.ts',
        ])
        expect(found.nonLiteral.map((entry) => entry.text)).toEqual([
            'vi.mock(name)',
            'vi.mock(`#config/${name}`)',
            'vi.mock(resolveTarget(), () => ({}))',
        ])
        // The collector of the shipped code does not read them.
        expect(extractFromText(spec, ["vi.mock('#app/http/http-routes.js')"]).edges).toEqual([])
    })

    it('reads a name handed out again, with or without `from`, as an export edge to its module', () => {
        const helper = 'database/transaction.ts'
        const relaysOf = (...lines: string[]): string[] =>
            extractFromText(helper, lines)
                .edges.filter((edge) => edge.kind === 'export')
                .map((edge) => `${edge.from} -> ${edge.specifier}`)
        const relayed = [`${helper} -> ./db.js`]
        expect(relaysOf("export { db } from './db.js'")).toEqual(relayed)
        expect(relaysOf("export * from './db.js'")).toEqual(relayed)
        expect(relaysOf("import { db } from './db.js'", 'export { db }')).toEqual(relayed)
        expect(relaysOf("import { db } from './db.js'", 'export { db as client }')).toEqual(relayed)
        expect(relaysOf("import { db } from './db.js'", 'export default db')).toEqual(relayed)
        expect(
            relaysOf("import { db } from './db.js'", 'export const client = db as typeof db'),
        ).toEqual(relayed)
        expect(relaysOf("import * as client from './db.js'", 'export { client }')).toEqual(relayed)
        // Using the client is not handing it out; a local name exported is no edge.
        expect(
            relaysOf(
                "import { db } from './db.js'",
                'const timeoutMs = 1000',
                'export { timeoutMs }',
                'export const run = () => db',
                'export default timeoutMs',
            ),
        ).toEqual([])
    })

    // The extraction itself, on source text: every import form, its names and its type-onlyness.
    it.runIf(HAS_SAMPLE_MODULES)(
        'reads names, renames and type-only forms from the source text',
        () => {
            const from = 'app/features/support/fixture.ts'
            const text = [
                "import def, { a as b, c } from '#app/features/mfa/index.js'",
                "import type { T } from '#app/features/mfa/index.js'",
                "import { type U } from '../prompts/index.js'",
                "import * as ns from '#app/features/prompts/index.js'",
                "import '#app/features/prompts/index.js'",
                "export { x as y, z } from '#app/features/mfa/index.js'",
                "export * from '#app/features/mfa/index.js'",
                "export type { V } from '#app/features/mfa/index.js'",
                "type W = typeof import('#app/features/mfa/index.js')",
                "const lazy = () => import('#app/features/mfa/index.js')",
                'const computed = (path: string) => import(path)',
            ].join('\n')
            const sourceFile = ts.createSourceFile(
                join(srcDir, from),
                text,
                ts.ScriptTarget.Latest,
                true,
                ts.ScriptKind.TS,
            )
            const found = extractImports(sourceFile, from, (literal) =>
                resolveFrom(from, literal.text),
            )
            const mfa = 'app/features/mfa/index.ts'
            const prompts = 'app/features/prompts/index.ts'
            const named = (...pairs: [string, string][]) =>
                pairs.map(([imported, local]) => ({ imported, local }))
            expect(
                found.edges.map(({ to, kind, typeOnly, bindings }) => ({
                    to,
                    kind,
                    typeOnly,
                    bindings,
                })),
            ).toEqual([
                {
                    to: mfa,
                    kind: 'import',
                    typeOnly: false,
                    bindings: named(['default', 'def'], ['a', 'b'], ['c', 'c']),
                },
                { to: mfa, kind: 'import', typeOnly: true, bindings: named(['T', 'T']) },
                // `import { type U }` still loads the module.
                { to: prompts, kind: 'import', typeOnly: false, bindings: named(['U', 'U']) },
                { to: prompts, kind: 'import', typeOnly: false, bindings: undefined },
                { to: prompts, kind: 'import', typeOnly: false, bindings: undefined },
                {
                    to: mfa,
                    kind: 'export',
                    typeOnly: false,
                    bindings: named(['x', 'y'], ['z', 'z']),
                },
                { to: mfa, kind: 'export', typeOnly: false, bindings: undefined },
                { to: mfa, kind: 'export', typeOnly: true, bindings: named(['V', 'V']) },
                { to: mfa, kind: 'import-type-node', typeOnly: true, bindings: undefined },
                { to: mfa, kind: 'dynamic', typeOnly: false, bindings: undefined },
            ])
            expect(found.nonLiteral).toEqual([{ from, text: 'import(path)' }])
        },
    )

    // A name imported and exported again without `from` is an export edge to where it came from.
    it.runIf(HAS_SAMPLE_MODULES)(
        'reads an imported name handed out again as an export of its module',
        () => {
            const from = 'app/features/support/fixture.ts'
            const found = extractFromText(from, [
                "import def, { a, type U } from '#app/features/mfa/index.js'",
                "import type { T } from '#app/features/mfa/index.js'",
                "import * as ns from '#app/features/prompts/index.js'",
                'const local = 1',
                'export { a, a as b, def as c, T, U, local }',
                'export type { a as d }',
                'export { type a as e }',
                'export { ns }',
                'export const f = (a)',
                'export const g = local',
                'export default def',
            ])
            const mfa = 'app/features/mfa/index.ts'
            const prompts = 'app/features/prompts/index.ts'
            const reexport = (
                to: string,
                typeOnly: boolean,
                imported?: string,
                local?: string,
            ) => ({
                to,
                specifier:
                    to === mfa ? '#app/features/mfa/index.js' : '#app/features/prompts/index.js',
                typeOnly,
                bindings:
                    imported === undefined ? undefined : [{ imported, local: local ?? imported }],
            })
            expect(
                found.edges
                    .filter((edge) => edge.kind === 'export')
                    .map(({ to, specifier, typeOnly, bindings }) => ({
                        to,
                        specifier,
                        typeOnly,
                        bindings,
                    })),
            ).toEqual([
                reexport(mfa, false, 'a'),
                reexport(mfa, false, 'a', 'b'),
                reexport(mfa, false, 'default', 'c'),
                // Type-only when the import or the export is.
                reexport(mfa, true, 'T'),
                reexport(mfa, true, 'U'),
                reexport(mfa, true, 'a', 'd'),
                reexport(mfa, true, 'a', 'e'),
                // A namespace handed out is the whole module.
                reexport(prompts, false),
                reexport(mfa, false, 'a', 'f'),
                reexport(mfa, false, 'default', 'default'),
            ])
        },
    )
})
