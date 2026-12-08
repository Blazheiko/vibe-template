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

// A feature (app/features/<name>/) holds every layer of one domain in one folder; a file's
// layer is its name: `*-repository.ts`, `*-service.ts`, `*-controller.ts`, `*-transformer.ts`,
// `routes.ts` (HTTP) and `ws-routes.ts` (WS). The layer rules below apply to it as to
// app/repositories, app/services and the rest.
const FEATURE = /^app\/features\/([^/]+)\//
const featureOf = (path: string): string | undefined => FEATURE.exec(path)?.[1]
const inFeatureAs =
    (suffix: RegExp) =>
    (path: string): boolean =>
        featureOf(path) !== undefined && suffix.test(path)
const isFeatureRepository = inFeatureAs(/-repository\.ts$/)
const isFeatureService = inFeatureAs(/-service\.ts$/)
const isFeatureController = inFeatureAs(/-controller\.ts$/)
const isFeatureTransformer = inFeatureAs(/-transformer\.ts$/)
const isFeatureHttpRoutes = inFeatureAs(/\/routes\.ts$/)
const isFeatureWsRoutes = inFeatureAs(/\/ws-routes\.ts$/)
/** Either route file of a feature: the same layer, the same rules. */
const isFeatureRoutes = (path: string): boolean =>
    isFeatureHttpRoutes(path) || isFeatureWsRoutes(path)
const isFeatureJobs = inFeatureAs(/\/jobs\.ts$/)

/** The layer of a feature file by its name; a name with no layer makes it a helper. */
type FeatureRole =
    'index' | 'routes' | 'jobs' | 'controller' | 'service' | 'transformer' | 'repository' | 'helper'
const featureRoleOf = (path: string): FeatureRole => {
    if (path.endsWith('/index.ts')) return 'index'
    if (isFeatureRoutes(path)) return 'routes'
    if (isFeatureJobs(path)) return 'jobs'
    if (isFeatureController(path)) return 'controller'
    if (isFeatureService(path)) return 'service'
    if (isFeatureTransformer(path)) return 'transformer'
    if (isFeatureRepository(path)) return 'repository'
    return 'helper'
}

/**
 * Inside a feature the layers import in one direction: what each layer may import from its own
 * feature. A helper (texts, a policy, a pure function) is at the bottom, the entries at the top.
 * A transformer reads a repository's row type only (the rule on transformers below).
 */
const FEATURE_LAYER_IMPORTS: Readonly<Record<FeatureRole, readonly FeatureRole[]>> = {
    helper: ['helper'],
    repository: ['helper', 'repository'],
    transformer: ['helper', 'repository', 'transformer'],
    service: ['helper', 'repository', 'transformer', 'service'],
    controller: ['helper', 'service', 'controller'],
    routes: ['helper', 'controller'],
    jobs: ['helper', 'service'],
    index: ['helper', 'service'],
}

const isRepositoryFile = (path: string): boolean =>
    path.startsWith('app/repositories/') || isFeatureRepository(path)
/** A module of the app/repositories barrel (feature repositories have none). */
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
        expect(resolveFrom('app/features/health/readiness-service.ts', '#logger')).toBe(
            'vendor/utils/logger.ts',
        )
    })

    it('controllers, middlewares and websocket do not import repositories', () => {
        expect(
            offenders(
                (path) =>
                    /^app\/(controllers|middlewares|websocket)\//.test(path) ||
                    isFeatureController(path) ||
                    isFeatureRoutes(path) ||
                    isFeatureJobs(path),
                isRepositoryFile,
            ),
        ).toEqual([])
    })

    it('outside app/repositories, repositories are imported through the barrel', () => {
        expect(
            offenders((path) => !path.startsWith('app/repositories/'), isRepositoryModule),
        ).toEqual([])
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
        const readiness = 'app/features/health/readiness-service.ts'
        // A moved file would leave the rule checking nothing.
        expect(files).toContain(readiness)
        expect(
            offenders(
                (path) => path === readiness,
                (to) => to.startsWith('app/scheduler/'),
            ),
        ).toEqual([])
    })

    it('services do not query the database directly', () => {
        expect(
            offenders(
                (path) => path.startsWith('app/services/') || isFeatureService(path),
                (to) => to === 'database/db.ts' || to === 'database/schema.ts',
            ),
        ).toEqual([])
    })

    // A database row (`typeof table.$inferSelect`) reaches an answer only through a transformer.
    // The layers that build the answer never see the database module, not even its types; a row
    // type from a repository is closed to them by the rule on repositories above. `shared` cannot
    // import the backend at all (it is not one of its dependencies).
    const isAnswerLayer = (path: string): boolean =>
        /^app\/(controllers|routes|routing|middlewares|websocket)\//.test(path) ||
        isFeatureController(path) ||
        isFeatureRoutes(path) ||
        isFeatureJobs(path)
    // The tables and the client (Redis is not a row store: its keys are read through services).
    const isDatabaseModule = (to: string): boolean =>
        to === 'database/schema.ts' || to === 'database/relations.ts' || to === 'database/db.ts'

    it('controllers, routes and routing do not import the database modules', () => {
        expect(offenders(isAnswerLayer, isDatabaseModule)).toEqual([])
    })

    it('names a row type leaking into a controller', () => {
        const leak: ImportEdge = {
            from: 'app/features/notifications/notification-controller.ts',
            to: 'database/schema.ts',
            specifier: '#database/schema.js',
            kind: 'import',
            typeOnly: true,
        }
        expect(offenders(isAnswerLayer, isDatabaseModule, [...edges, leak])).toEqual([
            'app/features/notifications/notification-controller.ts -> #database/schema.js',
        ])
    })

    // A transformer is a pure function of a row: it reads the row type of a repository and
    // calls nothing.
    it('transformers import no service and no repository at run time', () => {
        const isTransformer = (path: string): boolean =>
            path.startsWith('app/transformers/') || isFeatureTransformer(path)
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

    // A feature is entered through its index.ts; the registries take its other entries,
    // http-routes.ts its routes.ts, ws-routes.ts its ws-routes.ts and the job registry its jobs.ts,
    // so a service that calls a feature loads neither its HTTP nor its WS layer nor its jobs.
    // Inside the feature its files import each other freely; tests are left out of the graph.
    const FEATURE_ROUTE_TABLE = 'app/routes/http-routes.ts'
    const FEATURE_WS_ROUTE_TABLE = 'app/routes/ws-routes.ts'
    const FEATURE_JOB_REGISTRY = 'app/scheduler/jobs/index.ts'
    const featureBoundaryOffenders = (among: readonly ImportEdge[]): string[] =>
        among
            .filter((edge) => {
                const target = edge.to === undefined ? undefined : featureOf(edge.to)
                if (target === undefined || featureOf(edge.from) === target) return false
                if (edge.to === `app/features/${target}/index.ts`) return false
                const to = edge.to ?? ''
                if (edge.from === FEATURE_ROUTE_TABLE && isFeatureHttpRoutes(to)) return false
                if (edge.from === FEATURE_WS_ROUTE_TABLE && isFeatureWsRoutes(to)) return false
                return !(edge.from === FEATURE_JOB_REGISTRY && isFeatureJobs(to))
            })
            .map((edge) => `${edge.from} -> ${edge.specifier}`)

    it('outside a feature, only its index.ts is imported (routes.ts, ws-routes.ts and jobs.ts by their registries)', () => {
        expect(edges.some((edge) => edge.to?.startsWith('app/features/') === true)).toBe(true)
        expect(
            edges.some(
                (edge) => edge.from === FEATURE_WS_ROUTE_TABLE && isFeatureWsRoutes(edge.to ?? ''),
            ),
        ).toBe(true)
        expect(featureBoundaryOffenders(edges)).toEqual([])
    })

    it('names an import into a feature that bypasses its index.ts', () => {
        const bypass: ImportEdge = {
            from: 'app/features/auth/auth-service.ts',
            to: 'app/features/notifications/notification-service.ts',
            specifier: '#app/features/notifications/notification-service.js',
            kind: 'import',
            typeOnly: true,
        }
        const routesElsewhere: ImportEdge = {
            from: FEATURE_JOB_REGISTRY,
            to: 'app/features/notifications/routes.ts',
            specifier: '#app/features/notifications/routes.js',
            kind: 'import',
            typeOnly: false,
        }
        const jobsElsewhere: ImportEdge = {
            from: FEATURE_ROUTE_TABLE,
            to: 'app/features/notifications/jobs.ts',
            specifier: '#app/features/notifications/jobs.js',
            kind: 'import',
            typeOnly: false,
        }
        // Each route table takes the route file of its own transport only.
        const wsRoutesInHttpTable: ImportEdge = {
            from: FEATURE_ROUTE_TABLE,
            to: 'app/features/support/ws-routes.ts',
            specifier: '#app/features/support/ws-routes.js',
            kind: 'import',
            typeOnly: false,
        }
        const httpRoutesInWsTable: ImportEdge = {
            from: FEATURE_WS_ROUTE_TABLE,
            to: 'app/features/support/routes.ts',
            specifier: '#app/features/support/routes.js',
            kind: 'import',
            typeOnly: false,
        }
        const wsRoutesElsewhere: ImportEdge = {
            from: 'app/features/auth/auth-service.ts',
            to: 'app/features/support/ws-routes.ts',
            specifier: '#app/features/support/ws-routes.js',
            kind: 'import',
            typeOnly: true,
        }
        expect(
            featureBoundaryOffenders([
                ...edges,
                bypass,
                routesElsewhere,
                jobsElsewhere,
                wsRoutesInHttpTable,
                httpRoutesInWsTable,
                wsRoutesElsewhere,
            ]),
        ).toEqual([
            'app/features/auth/auth-service.ts -> #app/features/notifications/notification-service.js',
            `${FEATURE_JOB_REGISTRY} -> #app/features/notifications/routes.js`,
            `${FEATURE_ROUTE_TABLE} -> #app/features/notifications/jobs.js`,
            `${FEATURE_ROUTE_TABLE} -> #app/features/support/ws-routes.js`,
            `${FEATURE_WS_ROUTE_TABLE} -> #app/features/support/routes.js`,
            'app/features/auth/auth-service.ts -> #app/features/support/ws-routes.js',
        ])
    })

    // The public surface of a feature is its services and their types: never a repository, the
    // controller or the routes (those reach http-routes.ts through routes.ts, ws-routes.ts through
    // ws-routes.ts).
    it("a feature's index.ts exports no repository, controller, transformer, routes or jobs", () => {
        expect(
            edges
                .filter(
                    (edge) =>
                        /^app\/features\/[^/]+\/index\.ts$/.test(edge.from) &&
                        edge.to !== undefined &&
                        (isFeatureRepository(edge.to) ||
                            isFeatureController(edge.to) ||
                            isFeatureTransformer(edge.to) ||
                            isFeatureRoutes(edge.to) ||
                            isFeatureJobs(edge.to)),
                )
                .map((edge) => `${edge.from} -> ${edge.specifier}`),
        ).toEqual([])
    })

    // A feature's files are only one domain's: no controller of app/controllers. The helpers every
    // controller shares (app/controllers/shared: respond, mapControllerError…) are not a domain.
    it('feature files import no controller outside their feature', () => {
        expect(
            offenders(
                (path) => featureOf(path) !== undefined,
                (to) =>
                    to.startsWith('app/controllers/') && !to.startsWith('app/controllers/shared/'),
            ),
        ).toEqual([])
    })

    const featureLayerEdgeCount = (): number =>
        edges.filter(
            (edge) =>
                featureOf(edge.from) !== undefined &&
                edge.to !== undefined &&
                featureOf(edge.to) === featureOf(edge.from),
        ).length

    const layerOrderOffenders = (among: readonly ImportEdge[]): string[] =>
        among
            .filter((edge) => {
                const feature = featureOf(edge.from)
                if (feature === undefined || edge.to === undefined) return false
                if (featureOf(edge.to) !== feature) return false
                const from = featureRoleOf(edge.from)
                return !FEATURE_LAYER_IMPORTS[from].includes(featureRoleOf(edge.to))
            })
            .map(
                (edge) =>
                    `${edge.from} (${featureRoleOf(edge.from)}) -> ${edge.specifier} (${featureRoleOf(edge.to ?? '')})`,
            )

    it('inside a feature, the layers import in one direction only', () => {
        expect(featureLayerEdgeCount()).toBeGreaterThan(0)
        expect(layerOrderOffenders(edges)).toEqual([])
    })

    it('names a layer of a feature that imports a layer above it', () => {
        const upward: ImportEdge = {
            from: 'app/features/notifications/notification-service.ts',
            to: 'app/features/notifications/notification-controller.ts',
            specifier: './notification-controller.js',
            kind: 'import',
            typeOnly: true,
        }
        // A WS route file is a routes layer: it calls a controller, never a service.
        const wsRoutesToService: ImportEdge = {
            from: 'app/features/support/ws-routes.ts',
            to: 'app/features/support/support-service.ts',
            specifier: './support-service.js',
            kind: 'import',
            typeOnly: false,
        }
        expect(layerOrderOffenders([...edges, upward, wsRoutesToService])).toEqual([
            'app/features/notifications/notification-service.ts (service) -> ./notification-controller.js (controller)',
            'app/features/support/ws-routes.ts (routes) -> ./support-service.js (service)',
        ])
    })

    // A file whose name names no layer is held to the strictest rule: it reaches neither the
    // database nor a repository, so a repository named off-convention (`notes-store.ts`) fails
    // here instead of escaping the repository rules.
    const helperOffenders = (among: readonly ImportEdge[]): string[] =>
        among
            .filter(
                (edge) =>
                    featureOf(edge.from) !== undefined &&
                    featureRoleOf(edge.from) === 'helper' &&
                    edge.to !== undefined &&
                    (isDatabaseModule(edge.to) || isRepositoryFile(edge.to)),
            )
            .map((edge) => `${edge.from} -> ${edge.specifier}`)

    it('a feature file without a layer in its name reaches no database and no repository', () => {
        expect(helperOffenders(edges)).toEqual([])
    })

    it('names a repository of a feature named without the -repository suffix', () => {
        const store: ImportEdge = {
            from: 'app/features/notifications/notification-store.ts',
            to: 'database/db.ts',
            specifier: '#database/db.js',
            kind: 'import',
            typeOnly: false,
        }
        expect(helperOffenders([...edges, store])).toEqual([
            'app/features/notifications/notification-store.ts -> #database/db.js',
        ])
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
