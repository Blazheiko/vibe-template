import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

// Import rules of the layered architecture (documentation/backend/architecture.md,
// code-issues items 22, 24) and the absence of runtime import cycles.
// Static check of the sources, no modules are loaded: one ts.Program over the backend
// tsconfig, imports read from the AST and resolved with ts.resolveModuleName, so the
// `#app/...` aliases and relative paths meet at the same file.
const packageRoot = fileURLToPath(new URL('../../', import.meta.url))
const srcDir = join(packageRoot, 'src')

type ImportKind = 'import' | 'export' | 'dynamic' | 'import-type-node'

interface ImportEdge {
    // Paths relative to packages/backend/src, with `/` separators.
    readonly from: string
    // undefined when the target is outside the backend sources (a package, `shared`).
    readonly to: string | undefined
    readonly specifier: string
    readonly kind: ImportKind
    // Erased at compile time: `import type`, `export type ... from`, `typeof import('...')`.
    // `import { type A }` / `export { type A } from` are not: under verbatimModuleSyntax they
    // emit an empty `import {}` / `export {} from`, which still loads the module and fixes the
    // evaluation order, so they stay runtime edges.
    readonly typeOnly: boolean
}

const toSrcPath = (fileName: string): string | undefined => {
    const path = relative(srcDir, fileName)
    return path.startsWith('..') || path === '' ? undefined : path.split(sep).join('/')
}

// src/test-support is test code (helpers of the specs, a PG/Redis test client) and is
// left out of the graph the way tsconfig.build.json leaves it out of the build: the layer rules
// and the cycle check are about the code that ships.
const isTestFile = (path: string): boolean =>
    /\.(spec|test)\.ts$/.test(path) || path.startsWith('test-support/')

const readConfig = (): ts.ParsedCommandLine => {
    const configPath = join(packageRoot, 'tsconfig.json')
    const parsed = ts.getParsedCommandLineOfConfigFile(
        configPath,
        {},
        {
            ...ts.sys,
            onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
                throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))
            },
        },
    )
    if (parsed === undefined) throw new Error(`cannot read ${configPath}`)
    return parsed
}

const config = readConfig()
const options = config.options
const resolutionCache = ts.createModuleResolutionCache(
    packageRoot,
    (fileName) => (ts.sys.useCaseSensitiveFileNames ? fileName : fileName.toLowerCase()),
    options,
)

// Resolves a specifier with the backend tsconfig (`paths` and NodeNext); undefined when the
// target is outside the backend sources (a package, `shared`).
const resolveImport = (
    specifier: string,
    containingFile: string,
    mode: ts.ResolutionMode,
): string | undefined => {
    const { resolvedModule } = ts.resolveModuleName(
        specifier,
        containingFile,
        options,
        ts.sys,
        resolutionCache,
        undefined,
        mode,
    )
    return resolvedModule === undefined || resolvedModule.isExternalLibraryImport === true
        ? undefined
        : toSrcPath(resolvedModule.resolvedFileName)
}

const collectImports = (): { edges: ImportEdge[]; files: string[] } => {
    // One program over the backend sources. Imports are resolved below, by hand, so
    // dependencies and lib files are never loaded or type-checked.
    const program = ts.createProgram({
        rootNames: config.fileNames,
        options: { ...options, noResolve: true, noLib: true, types: [] },
    })
    const edges: ImportEdge[] = []
    const files: string[] = []

    for (const sourceFile of program.getSourceFiles()) {
        const from = toSrcPath(sourceFile.fileName)
        if (from === undefined || sourceFile.isDeclarationFile || isTestFile(from)) continue
        files.push(from)

        const add = (literal: ts.StringLiteralLike, kind: ImportKind, typeOnly: boolean) => {
            const mode = ts.getModeForUsageLocation(sourceFile, literal, options)
            const to = resolveImport(literal.text, sourceFile.fileName, mode)
            edges.push({ from, to, specifier: literal.text, kind, typeOnly })
        }

        const visit = (node: ts.Node): void => {
            if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
                add(
                    node.moduleSpecifier,
                    'import',
                    node.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword,
                )
            } else if (
                ts.isExportDeclaration(node) &&
                node.moduleSpecifier !== undefined &&
                ts.isStringLiteral(node.moduleSpecifier)
            ) {
                add(node.moduleSpecifier, 'export', node.isTypeOnly)
            } else if (
                ts.isCallExpression(node) &&
                node.expression.kind === ts.SyntaxKind.ImportKeyword &&
                node.arguments[0] !== undefined &&
                ts.isStringLiteralLike(node.arguments[0])
            ) {
                add(node.arguments[0], 'dynamic', false)
            } else if (
                ts.isImportTypeNode(node) &&
                ts.isLiteralTypeNode(node.argument) &&
                ts.isStringLiteral(node.argument.literal)
            ) {
                add(node.argument.literal, 'import-type-node', true)
            }
            ts.forEachChild(node, visit)
        }
        ts.forEachChild(sourceFile, visit)
    }
    return { edges, files }
}

const { edges, files } = collectImports()

// The layer rules cover the importers in src/app. Every import form counts, type-only
// included: "not even as types" (documentation/backend/architecture.md).
const offenders = (
    inDir: (path: string) => boolean,
    forbidden: (to: string) => boolean,
    among: readonly ImportEdge[] = edges,
) =>
    among
        .filter(
            (edge) =>
                edge.from.startsWith('app/') &&
                inDir(edge.from) &&
                edge.to !== undefined &&
                forbidden(edge.to),
        )
        .map((edge) => `${edge.from} -> ${edge.specifier}`)

const isRepositoryFile = (path: string): boolean => path.startsWith('app/repositories/')
const isRepositoryModule = (path: string): boolean =>
    /^app\/repositories\/.+-repository\.ts$/.test(path)

// Negative controls resolve a specifier as the collector does.
const resolveFrom = (from: string, specifier: string): string | undefined =>
    resolveImport(specifier, join(srcDir, from), ts.ModuleKind.ESNext)

// Runtime import cycles. Type-only edges are erased by the compiler and do not
// count. A cycle listed here is a known one, kept until its follow-up feature breaks it;
// the list must shrink, never silently grow.
interface CycleException {
    readonly files: readonly string[]
    readonly since: string
    readonly followUp: string
}
const KNOWN_CYCLES: readonly CycleException[] = []

// Tarjan's strongly connected components over the runtime graph.
const runtimeCycles = (): string[][] => {
    const graph = new Map<string, Set<string>>(files.map((file) => [file, new Set()]))
    for (const edge of edges) {
        if (edge.typeOnly || edge.to === undefined || !graph.has(edge.to)) continue
        graph.get(edge.from)?.add(edge.to)
    }
    const index = new Map<string, number>()
    const low = new Map<string, number>()
    const stack: string[] = []
    const onStack = new Set<string>()
    const components: string[][] = []
    let counter = 0
    const strongConnect = (node: string): void => {
        index.set(node, counter)
        low.set(node, counter)
        counter++
        stack.push(node)
        onStack.add(node)
        for (const next of graph.get(node) ?? []) {
            if (!index.has(next)) {
                strongConnect(next)
                low.set(node, Math.min(low.get(node) ?? 0, low.get(next) ?? 0))
            } else if (onStack.has(next)) {
                low.set(node, Math.min(low.get(node) ?? 0, index.get(next) ?? 0))
            }
        }
        if (low.get(node) !== index.get(node)) return
        const component: string[] = []
        let member: string | undefined
        do {
            member = stack.pop()
            if (member === undefined) break
            onStack.delete(member)
            component.push(member)
        } while (member !== node)
        if (component.length > 1 || graph.get(node)?.has(node) === true) {
            components.push(component.sort())
        }
    }
    for (const node of graph.keys()) if (!index.has(node)) strongConnect(node)
    return components.sort((a, b) => (a[0] ?? '').localeCompare(b[0] ?? ''))
}

describe('layering', () => {
    it('reads every import form and resolves aliases and relative paths to one file', () => {
        expect(files.length).toBeGreaterThan(100)
        const kinds = new Set<string>(edges.map((edge) => edge.kind))
        expect(['import', 'export', 'dynamic'].filter((kind) => !kinds.has(kind))).toEqual([])
        expect(edges.some((edge) => edge.typeOnly && edge.kind === 'import')).toBe(true)
        // A backend specifier that does not resolve would silently escape every rule.
        expect(
            edges
                .filter((edge) => /^(\.|#)/.test(edge.specifier) && edge.to === undefined)
                .map((edge) => `${edge.from} -> ${edge.specifier}`),
        ).toEqual([])
        // Negative control: both spellings of one module meet.
        expect(resolveFrom('app/scheduler/scheduler.ts', '#app/repositories/index.js')).toBe(
            'app/repositories/index.ts',
        )
        expect(resolveFrom('app/scheduler/scheduler.ts', '../repositories/index.js')).toBe(
            'app/repositories/index.ts',
        )
        expect(resolveFrom('app/services/core/readiness-service.ts', '#logger')).toBe(
            'vendor/utils/logger.ts',
        )
    })

    it('controllers, middlewares and websocket do not import repositories', () => {
        expect(
            offenders(
                (path) => /^app\/(controllers|middlewares|websocket)\//.test(path),
                isRepositoryFile,
            ),
        ).toEqual([])
    })

    it('outside app/repositories, repositories are imported through the barrel', () => {
        expect(offenders((path) => !isRepositoryFile(path), isRepositoryModule)).toEqual([])
    })

    // By a runtime export: an `export type { … } from` line exports no value, so a
    // module reached only that way is still imported around the barrel. The exception is a
    // helper of the repositories themselves: token-repository.ts holds the factory the four
    // token repositories of auth/ are built with, and the barrel gives out only its interface.
    const BARREL_TYPE_ONLY_MODULES = ['app/repositories/auth/token-repository.ts']
    it('every repository module is exported by the barrel', () => {
        const exported = new Set(
            edges
                .filter(
                    (edge) =>
                        edge.from === 'app/repositories/index.ts' &&
                        edge.kind === 'export' &&
                        !edge.typeOnly,
                )
                .map((edge) => edge.to),
        )
        const modules = files.filter(isRepositoryModule)
        expect(modules.length).toBeGreaterThan(0)
        // A stale exception (moved, renamed, or now exported) would hide a new module.
        expect(
            BARREL_TYPE_ONLY_MODULES.filter(
                (module) => !modules.includes(module) || exported.has(module),
            ),
        ).toEqual([])
        expect(
            modules.filter(
                (module) => !exported.has(module) && !BARREL_TYPE_ONLY_MODULES.includes(module),
            ),
        ).toEqual([])
    })

    // The audit log is append-only; its repository has no update of any kind.
    it('the audit-events repository only inserts, lists and purges', async () => {
        const { auditEventsRepository } =
            await import('#app/repositories/audit/audit-events-repository.js')
        expect(Object.keys(auditEventsRepository).sort()).toEqual([
            'countPurgeable',
            'insert',
            'list',
            'purgeBatch',
        ])
    })

    it('repositories do not log', () => {
        expect(offenders(isRepositoryFile, (to) => /(^|\/)logger\.ts$/.test(to))).toEqual([])
    })

    // Jobs call services, as controllers do.
    it('the scheduler does not import repositories', () => {
        expect(offenders((path) => path.startsWith('app/scheduler/'), isRepositoryFile)).toEqual([])
    })

    it('readiness does not depend on the scheduler', () => {
        expect(
            offenders(
                (path) => path === 'app/services/core/readiness-service.ts',
                (to) => to.startsWith('app/scheduler/'),
            ),
        ).toEqual([])
    })

    it('services do not query the database directly', () => {
        expect(
            offenders(
                (path) => path.startsWith('app/services/'),
                (to) => to === 'database/db.ts' || to === 'database/schema.ts',
            ),
        ).toEqual([])
    })

    // A database row (`typeof table.$inferSelect`) reaches an answer only through a transformer.
    // The layers that build the answer never see the database module, not even its types; a row
    // type from a repository is closed to them by the rule on repositories above. `shared` cannot
    // import the backend at all (it is not one of its dependencies).
    const isAnswerLayer = (path: string): boolean =>
        /^app\/(controllers|routes|routing|middlewares|websocket)\//.test(path)
    // The tables and the client (Redis is not a row store: its keys are read through services).
    const isDatabaseModule = (to: string): boolean =>
        to === 'database/schema.ts' || to === 'database/relations.ts' || to === 'database/db.ts'

    it('controllers, routes and routing do not import the database modules', () => {
        expect(offenders(isAnswerLayer, isDatabaseModule)).toEqual([])
    })

    it('names a row type leaking into a controller', () => {
        const leak: ImportEdge = {
            from: 'app/controllers/http/notifications/notification-controller.ts',
            to: 'database/schema.ts',
            specifier: '#database/schema.js',
            kind: 'import',
            typeOnly: true,
        }
        expect(offenders(isAnswerLayer, isDatabaseModule, [...edges, leak])).toEqual([
            'app/controllers/http/notifications/notification-controller.ts -> #database/schema.js',
        ])
    })

    // A transformer is a pure function of a row: it reads the row type of a repository and
    // calls nothing.
    it('transformers import no service and no repository at run time', () => {
        const isTransformer = (path: string): boolean => path.startsWith('app/transformers/')
        expect(
            offenders(
                isTransformer,
                (to) => to.startsWith('app/services/') || isDatabaseModule(to),
            ),
        ).toEqual([])
        expect(
            edges
                .filter(
                    (edge) =>
                        isTransformer(edge.from) &&
                        edge.to !== undefined &&
                        isRepositoryFile(edge.to) &&
                        !edge.typeOnly,
                )
                .map((edge) => `${edge.from} -> ${edge.specifier}`),
        ).toEqual([])
    })

    it('the backend runtime import graph has no cycles beyond the known ones', () => {
        const key = (members: readonly string[]): string => [...members].sort().join(' <-> ')
        const found = runtimeCycles().map(key)
        const known = KNOWN_CYCLES.map((cycle) => key(cycle.files))
        expect(found.filter((cycle) => !known.includes(cycle))).toEqual([])
        // A broken cycle leaves the list: a stale exception would hide a new one.
        expect(known.filter((cycle) => !found.includes(cycle))).toEqual([])
    })
})
