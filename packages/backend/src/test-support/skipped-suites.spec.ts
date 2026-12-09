import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

// A skipped PG or Redis suite does no I/O. Vitest calls the factory of a skipped `describe` to list
// its tests, so the factory itself runs without PG_TEST_URL / REDIS_TEST_URL. Static check of every
// *.pg.test.ts and *.redis.test.ts, no module is loaded:
// - an async `describe` factory sits inside a `describeIf(...)` suite (describe-if.ts), which does
//   not call the factory of a skipped suite;
// - the only `await` at the top level of a factory is `await import(...)` inside such a suite: data
//   setup goes in beforeAll / beforeEach or the tests;
// Code at the top level of the module is out of scope: it runs whether the suite is skipped or not,
// like the static imports, and nobody reads it as skipped.

const srcDir = fileURLToPath(new URL('../', import.meta.url))
const SUITE_FILE = /\.(pg|redis)\.test\.ts$/

interface Finding {
    line: number
    message: string
}

interface Scope {
    kind: 'module' | 'factory' | 'function'
    gated: boolean
}

const rootIdentifier = (expression: ts.Expression): string | undefined => {
    let current = expression
    while (ts.isCallExpression(current) || ts.isPropertyAccessExpression(current)) {
        current = current.expression
    }
    return ts.isIdentifier(current) ? current.text : undefined
}

const isAsync = (node: ts.SignatureDeclaration): boolean =>
    ts.canHaveModifiers(node) &&
    (ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword) ?? false)

const isImportCall = (expression: ts.Expression): boolean =>
    ts.isCallExpression(expression) && expression.expression.kind === ts.SyntaxKind.ImportKeyword

const findSkippedSuiteIo = (fileName: string, text: string): Finding[] => {
    const sourceFile = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true)
    const findings: Finding[] = []
    const report = (node: ts.Node, message: string): void => {
        const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile))
        findings.push({ line: line + 1, message })
    }

    const visit = (node: ts.Node, scope: Scope): void => {
        if (ts.isCallExpression(node)) {
            const root = rootIdentifier(node.expression)
            const factory = node.arguments.find(
                (arg): arg is ts.ArrowFunction | ts.FunctionExpression =>
                    ts.isArrowFunction(arg) || ts.isFunctionExpression(arg),
            )
            if ((root === 'describe' || root === 'describeIf') && factory !== undefined) {
                const gated = scope.gated || root === 'describeIf'
                if (isAsync(factory) && !gated) {
                    report(
                        factory,
                        'async describe factory outside describeIf: Vitest calls it when the suite is skipped',
                    )
                }
                visit(node.expression, scope)
                for (const arg of node.arguments) {
                    if (arg === factory)
                        ts.forEachChild(arg, (child) => {
                            visit(child, { kind: 'factory', gated })
                        })
                    else visit(arg, scope)
                }
                return
            }
        }
        if (ts.isFunctionLike(node)) {
            ts.forEachChild(node, (child) => {
                visit(child, { kind: 'function', gated: scope.gated })
            })
            return
        }
        if (scope.kind === 'factory') {
            if (ts.isAwaitExpression(node)) {
                if (!(scope.gated && isImportCall(node.expression))) {
                    report(
                        node,
                        'await at the top level of a describe factory: move it into beforeAll / beforeEach',
                    )
                }
            } else if (ts.isForOfStatement(node) && node.awaitModifier !== undefined) {
                report(
                    node,
                    'for await at the top level of a describe factory: move it into beforeAll / beforeEach',
                )
            }
        }
        ts.forEachChild(node, (child) => {
            visit(child, scope)
        })
    }

    visit(sourceFile, { kind: 'module', gated: false })
    return findings
}

const suiteFiles = (): string[] =>
    readdirSync(srcDir, { recursive: true, encoding: 'utf8' })
        .filter((path) => SUITE_FILE.test(path))
        .sort()

const messages = (text: string): string[] =>
    findSkippedSuiteIo('fixture.pg.test.ts', text).map((f) => `${String(f.line)}: ${f.message}`)

describe('skipped PG and Redis suites do no I/O', () => {
    it('every *.pg.test.ts and *.redis.test.ts passes', () => {
        const files = suiteFiles()
        // A broken directory walk must not pass on an empty list.
        expect(files.filter((path) => path.endsWith('.pg.test.ts')).length).toBeGreaterThan(50)
        expect(files.filter((path) => path.endsWith('.redis.test.ts')).length).toBeGreaterThan(10)

        const offenders = files.flatMap((path) =>
            findSkippedSuiteIo(path, readFileSync(join(srcDir, path), 'utf8')).map(
                (f) => `${path}:${String(f.line)} ${f.message}`,
            ),
        )
        expect(offenders).toEqual([])
    })

    describe('the check itself', () => {
        it('accepts imports in a describeIf factory and setup in hooks', () => {
            const text = [
                "vi.mock('#logger', async (importActual) => ({ ...(await importActual()) }))",
                "describeIf(hasPg)('suite', async () => {",
                "    const { db } = await import('#database/db.js')",
                "    await import('#app/start/index.js')",
                '    let id = 0',
                '    beforeAll(async () => { id = (await db.insert(users).values({})).id })',
                "    describe('nested', async () => {",
                "        const { x } = await import('./x.js')",
                "        it('works', async () => { await x(id) })",
                '    })',
                '})',
                "describe.skipIf(!hasRedis)('sync factory', () => {",
                '    const redis = createTestRedis()',
                '    beforeAll(async () => { await redis.connect() })',
                "    it('works', async () => { await redis.ping() })",
                '})',
            ].join('\n')
            expect(messages(text)).toEqual([])
        })

        it('rejects data setup awaited at the top level of a factory', () => {
            const text = [
                "describeIf(hasPg)('suite', async () => {",
                "    const { db } = await import('#database/db.js')",
                '    const [owner] = await db.insert(users).values({}).returning()',
                '    if (owner) { await db.delete(users) }',
                '})',
            ].join('\n')
            expect(messages(text)).toEqual([
                '3: await at the top level of a describe factory: move it into beforeAll / beforeEach',
                '4: await at the top level of a describe factory: move it into beforeAll / beforeEach',
            ])
        })

        it('rejects an async factory that describe.skipIf, runIf or plain describe would call', () => {
            const text = [
                "describe.skipIf(!hasPg)('a', async () => {",
                "    const { db } = await import('#database/db.js')",
                '})',
                "describe.runIf(hasPg)('b', async function () {})",
                "describe('c', () => {",
                "    describe('d', async () => {})",
                '})',
            ].join('\n')
            expect(messages(text)).toEqual([
                '1: async describe factory outside describeIf: Vitest calls it when the suite is skipped',
                '2: await at the top level of a describe factory: move it into beforeAll / beforeEach',
                '4: async describe factory outside describeIf: Vitest calls it when the suite is skipped',
                '6: async describe factory outside describeIf: Vitest calls it when the suite is skipped',
            ])
        })

        it('rejects a for await in a factory and leaves the module top level alone', () => {
            const text = [
                'const port = await getFreePort()',
                "describeIf(hasPg)('suite', async () => {",
                '    for await (const row of rows()) seen.push(row)',
                '})',
            ].join('\n')
            expect(messages(text)).toEqual([
                '3: for await at the top level of a describe factory: move it into beforeAll / beforeEach',
            ])
        })
    })
})
