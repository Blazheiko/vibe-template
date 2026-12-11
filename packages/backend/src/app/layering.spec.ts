import { existsSync, readdirSync, readFileSync } from 'node:fs'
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
    // An `export` edge is a re-export: `export … from`, or a name imported and exported again
    // without `from` (`import { a } from`, then `export { a as b }`), which points at the module
    // the name was imported from.
    // The names the edge takes from its target: `imported` is the name in the target, `local`
    // the name in the importer (for `export { a as b } from`, `b`). undefined when the edge
    // reaches the whole module: a namespace import or export, `export *`, a side-effect or
    // dynamic import, `typeof import(...)`.
    readonly bindings?: readonly ImportBinding[] | undefined
}

interface ImportBinding {
    readonly imported: string
    readonly local: string
}

const bindingOf = (element: ts.ImportSpecifier | ts.ExportSpecifier): ImportBinding => ({
    imported: (element.propertyName ?? element.name).text,
    local: element.name.text,
})

// What an import declaration takes, by name; undefined for the whole module. An empty list
// (`import {} from`) still loads the module and counts as the whole of it.
const importBindings = (clause: ts.ImportClause | undefined): ImportBinding[] | undefined => {
    if (clause === undefined) return undefined
    const named = clause.namedBindings
    if (named !== undefined && !ts.isNamedImports(named)) return undefined
    const bindings: ImportBinding[] = [
        ...(clause.name === undefined ? [] : [{ imported: 'default', local: clause.name.text }]),
        ...(named?.elements.map(bindingOf) ?? []),
    ]
    return bindings.length === 0 ? undefined : bindings
}

const exportBindings = (clause: ts.NamedExportBindings | undefined): ImportBinding[] | undefined =>
    clause === undefined || !ts.isNamedExports(clause) || clause.elements.length === 0
        ? undefined
        : clause.elements.map(bindingOf)

// A name a file imports, by its local name: where it came from and what it is there. `imported`
// is undefined for a namespace import (the whole module).
interface ImportedName {
    readonly literal: ts.StringLiteral
    readonly imported: string | undefined
    readonly typeOnly: boolean
}

const importedNames = (sourceFile: ts.SourceFile): Map<string, ImportedName> => {
    const names = new Map<string, ImportedName>()
    for (const statement of sourceFile.statements) {
        if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) {
            continue
        }
        const clause = statement.importClause
        if (clause === undefined) continue
        const literal = statement.moduleSpecifier
        const typeOnly = clause.phaseModifier === ts.SyntaxKind.TypeKeyword
        if (clause.name !== undefined) {
            names.set(clause.name.text, { literal, imported: 'default', typeOnly })
        }
        const named = clause.namedBindings
        if (named === undefined) continue
        if (ts.isNamespaceImport(named)) {
            names.set(named.name.text, { literal, imported: undefined, typeOnly })
            continue
        }
        for (const element of named.elements) {
            names.set(element.name.text, {
                literal,
                imported: (element.propertyName ?? element.name).text,
                typeOnly: typeOnly || element.isTypeOnly,
            })
        }
    }
    return names
}

// The identifier an exported expression is, through parentheses and type assertions
// (`(db)`, `db as Client`, `db satisfies Client`, `db!`); undefined for any other expression.
const identifierOf = (expression: ts.Expression): ts.Identifier | undefined => {
    let current = expression
    while (
        ts.isParenthesizedExpression(current) ||
        ts.isAsExpression(current) ||
        ts.isSatisfiesExpression(current) ||
        ts.isNonNullExpression(current) ||
        ts.isTypeAssertionExpression(current)
    ) {
        current = current.expression
    }
    return ts.isIdentifier(current) ? current : undefined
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

// A dynamic import whose argument is not a string literal: it resolves to no file, so it
// would escape every rule below; the backend has none (a test below keeps it so).
interface NonLiteralImport {
    readonly from: string
    readonly text: string
}

/**
 * The import edges of one source file, read from its AST. `resolve` turns a specifier into a
 * path under src (undefined outside it). Shared by the graph below and by the extraction fixture.
 */
const extractImports = (
    sourceFile: ts.SourceFile,
    from: string,
    resolve: (literal: ts.StringLiteralLike) => string | undefined,
): { edges: ImportEdge[]; nonLiteral: NonLiteralImport[] } => {
    const edges: ImportEdge[] = []
    const nonLiteral: NonLiteralImport[] = []
    const add = (
        literal: ts.StringLiteralLike,
        kind: ImportKind,
        typeOnly: boolean,
        bindings?: readonly ImportBinding[],
    ) => {
        edges.push({
            from,
            to: resolve(literal),
            specifier: literal.text,
            kind,
            typeOnly,
            bindings,
        })
    }

    // A file hands out an imported name without `from` as well: `export { db }`,
    // `export { db as client }`, `export default db`, `export const client = db`. Each is an export
    // edge to the module the name came from, as `export { db } from` would be; type-only when the
    // import or the export is.
    const imported = importedNames(sourceFile)
    const relay = (name: string, exported: string, exportTypeOnly: boolean): void => {
        const origin = imported.get(name)
        if (origin === undefined) return
        add(
            origin.literal,
            'export',
            origin.typeOnly || exportTypeOnly,
            origin.imported === undefined
                ? undefined
                : [{ imported: origin.imported, local: exported }],
        )
    }
    const relayLocalExport = (node: ts.Node): void => {
        if (
            ts.isExportDeclaration(node) &&
            node.moduleSpecifier === undefined &&
            node.exportClause !== undefined &&
            ts.isNamedExports(node.exportClause)
        ) {
            for (const element of node.exportClause.elements) {
                relay(
                    (element.propertyName ?? element.name).text,
                    element.name.text,
                    node.isTypeOnly || element.isTypeOnly,
                )
            }
        } else if (ts.isExportAssignment(node)) {
            const name = identifierOf(node.expression)
            if (name !== undefined) relay(name.text, 'default', false)
        } else if (
            ts.isVariableStatement(node) &&
            node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) ===
                true
        ) {
            for (const declaration of node.declarationList.declarations) {
                const name =
                    declaration.initializer === undefined
                        ? undefined
                        : identifierOf(declaration.initializer)
                if (name !== undefined && ts.isIdentifier(declaration.name)) {
                    relay(name.text, declaration.name.text, false)
                }
            }
        }
    }

    const visit = (node: ts.Node): void => {
        if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
            add(
                node.moduleSpecifier,
                'import',
                node.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword,
                importBindings(node.importClause),
            )
        } else if (
            ts.isExportDeclaration(node) &&
            node.moduleSpecifier !== undefined &&
            ts.isStringLiteral(node.moduleSpecifier)
        ) {
            add(node.moduleSpecifier, 'export', node.isTypeOnly, exportBindings(node.exportClause))
        } else if (
            ts.isCallExpression(node) &&
            node.expression.kind === ts.SyntaxKind.ImportKeyword
        ) {
            const argument = node.arguments[0]
            if (argument !== undefined && ts.isStringLiteralLike(argument)) {
                add(argument, 'dynamic', false)
            } else {
                nonLiteral.push({ from, text: node.getText(sourceFile) })
            }
        } else if (
            ts.isImportTypeNode(node) &&
            ts.isLiteralTypeNode(node.argument) &&
            ts.isStringLiteral(node.argument.literal)
        ) {
            add(node.argument.literal, 'import-type-node', true)
        }
        ts.forEachChild(node, visit)
    }
    // Top-level statements only: an export names a module-scope binding.
    ts.forEachChild(sourceFile, (statement) => {
        relayLocalExport(statement)
        visit(statement)
    })
    return { edges, nonLiteral }
}

const collectImports = (): {
    edges: ImportEdge[]
    files: string[]
    nonLiteralImports: NonLiteralImport[]
} => {
    // One program over the backend sources. Imports are resolved below, by hand, so
    // dependencies and lib files are never loaded or type-checked.
    const program = ts.createProgram({
        rootNames: config.fileNames,
        options: { ...options, noResolve: true, noLib: true, types: [] },
    })
    const edges: ImportEdge[] = []
    const files: string[] = []
    const nonLiteralImports: NonLiteralImport[] = []

    for (const sourceFile of program.getSourceFiles()) {
        const from = toSrcPath(sourceFile.fileName)
        if (from === undefined || sourceFile.isDeclarationFile || isTestFile(from)) continue
        files.push(from)
        const found = extractImports(sourceFile, from, (literal) =>
            resolveImport(
                literal.text,
                sourceFile.fileName,
                ts.getModeForUsageLocation(sourceFile, literal, options),
            ),
        )
        edges.push(...found.edges)
        nonLiteralImports.push(...found.nonLiteral)
    }
    return { edges, files, nonLiteralImports }
}

const { edges, files, nonLiteralImports } = collectImports()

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

// The database helpers that repositories and services share: the transaction and the executor
// types (transaction.ts), the reading of PostgreSQL error codes (db-errors.ts) and the database
// clock (db-clock.ts). They live next to the client in database/, are imported by their own path
// and are held to the rules of a repository: the layers that may not import a repository (answer
// layers, the scheduler, feature helpers, a transformer at run time) do not import them either.
const DATABASE_HELPERS: readonly string[] = [
    'database/transaction.ts',
    'database/db-errors.ts',
    'database/db-clock.ts',
]
const isDatabaseHelper = (path: string): boolean => DATABASE_HELPERS.includes(path)
/** A repository or a database helper: what only services and repositories reach. */
const isRepositoryFile = (path: string): boolean =>
    path.startsWith('app/repositories/') || isFeatureRepository(path) || isDatabaseHelper(path)
/** A module of the app/repositories barrel (feature repositories have none). */
const isRepositoryModule = (path: string): boolean =>
    /^app\/repositories\/.+-repository\.ts$/.test(path)

// Negative controls resolve a specifier as the collector does.
const resolveFrom = (from: string, specifier: string): string | undefined =>
    resolveImport(specifier, join(srcDir, from), ts.ModuleKind.ESNext)

// The collector run on source text, as if the text were the file `from`.
const extractFromText = (
    from: string,
    lines: readonly string[],
): { edges: ImportEdge[]; nonLiteral: NonLiteralImport[] } =>
    extractImports(
        ts.createSourceFile(
            join(srcDir, from),
            lines.join('\n'),
            ts.ScriptTarget.Latest,
            true,
            ts.ScriptKind.TS,
        ),
        from,
        (literal) => resolveFrom(from, literal.text),
    )

// Modules (documentation/backend/architecture.md, "Модулі"; documentation/backend/modules.md): an
// optional part of the application that the base code reaches only at its assembly points. The
// files of each module and the modules it requires come from its manifest,
// modules/<name>/module.json (checked against the tree by `make verify-modules`): its entries
// under packages/backend/src/, a folder ending with `/`, a file named in full. Tests are not in
// the graph, so test files are left out.
type ModuleName = string
interface ModuleManifest {
    readonly name: ModuleName
    readonly files: readonly string[]
    readonly requires: readonly ModuleName[]
    readonly slots: readonly { readonly file: string; readonly slot: string }[]
}
const MODULES_DIR = join(packageRoot, '../../modules')
const BACKEND_SRC = 'packages/backend/src/'
// A generated project holds the manifests of its installed modules only, none at all in `base`.
const MANIFESTS: readonly ModuleManifest[] = (
    existsSync(MODULES_DIR) ? readdirSync(MODULES_DIR, { withFileTypes: true }) : []
)
    .filter((entry) => entry.isDirectory())
    .map(
        (entry) =>
            JSON.parse(
                readFileSync(join(MODULES_DIR, entry.name, 'module.json'), 'utf8'),
            ) as ModuleManifest,
    )
const MODULE_FILES: Readonly<Record<ModuleName, readonly string[]>> = Object.fromEntries(
    MANIFESTS.map((manifest) => [
        manifest.name,
        manifest.files
            .filter((path) => path.startsWith(BACKEND_SRC))
            .map((path) => path.slice(BACKEND_SRC.length))
            .filter((path) => !/\.(spec|test)\.ts$/.test(path)),
    ]),
)
const MODULE_NAMES: readonly ModuleName[] = Object.keys(MODULE_FILES)
/**
 * The rule tests below take files of the `ai` and `support` modules as their samples; a project
 * without those modules skips them (the rules themselves still run over its whole tree).
 */
const HAS_SAMPLE_MODULES = ['ai', 'support'].every((name) => MODULE_NAMES.includes(name))
const ownedBy = (path: string, entry: string): boolean =>
    entry.endsWith('/') ? path.startsWith(entry) : path === entry
const moduleOf = (path: string): ModuleName | undefined =>
    MODULE_NAMES.find((name) => (MODULE_FILES[name] ?? []).some((entry) => ownedBy(path, entry)))
/** The modules a module may import, through their index.ts (and their tables) only. */
const MODULE_REQUIRES: Readonly<Record<ModuleName, readonly ModuleName[]>> = Object.fromEntries(
    MANIFESTS.map((manifest) => [manifest.name, manifest.requires]),
)
/**
 * The assembly points: the only base files that import a module. Each holds its named slots
 * (`// @module-slot <name>`) and takes from a module only that module's entry for its slot,
 * app/modules/<name>/<entry>. The repository barrel takes a module's repository module itself:
 * the barrel is the one way into the repositories (the rules above).
 */
interface AssemblyPoint {
    readonly slots: readonly string[]
    readonly entry: string | ((to: string) => boolean)
}
const ASSEMBLY_POINTS: Readonly<Record<string, AssemblyPoint>> = {
    'app/routes/http-routes.ts': { slots: ['routes'], entry: 'routes.ts' },
    'app/routes/ws-routes.ts': { slots: ['ws-routes'], entry: 'ws-routes.ts' },
    'app/scheduler/jobs/index.ts': { slots: ['jobs'], entry: 'jobs.ts' },
    // The early import of a module's instrumentation (`bootstrap`, first), and its startup.
    'index.ts': {
        slots: ['bootstrap', 'startup'],
        entry: (to) => /^app\/modules\/[^/]+\/(bootstrap|startup)\.ts$/.test(to),
    },
    'app/start/validate-runtime-config.ts': { slots: ['config'], entry: 'config.ts' },
    'scripts/seed/module-seeds.ts': { slots: ['seed'], entry: 'seed.ts' },
    'app/repositories/index.ts': { slots: ['repositories'], entry: isRepositoryModule },
    'app/ports/index.ts': { slots: ['ports'], entry: 'ports.ts' },
    'app/services/observability/error-reporter.ts': {
        slots: ['error-reporters'],
        entry: 'error-reporter.ts',
    },
}
/**
 * Known imports across modules outside the rule, each with the feature that removes it; the list
 * must shrink, never silently grow.
 */
interface ModuleException {
    readonly from: string
    readonly to: string
    readonly why: string
    readonly followUp: string
}
const KNOWN_MODULE_EXCEPTIONS: readonly ModuleException[] = []
const moduleBoundaryOffenders = (among: readonly ImportEdge[]): string[] =>
    among
        .filter((edge) => {
            const target = edge.to === undefined ? undefined : moduleOf(edge.to)
            if (target === undefined || edge.to === undefined) return false
            const source = moduleOf(edge.from)
            if (source === target) return false
            if (
                KNOWN_MODULE_EXCEPTIONS.some(
                    (exception) => exception.from === edge.from && exception.to === edge.to,
                )
            ) {
                return false
            }
            // Another module: only one it requires, only through its index.ts or its tables
            // (database/modules/<name>.ts: a seed of the requiring module writes into them).
            if (source !== undefined) {
                return !(
                    (MODULE_REQUIRES[source] ?? []).includes(target) &&
                    (edge.to === `app/modules/${target}/index.ts` ||
                        edge.to === `database/modules/${target}.ts`)
                )
            }
            // The base code: only an assembly point, only the module's entry of its slot.
            const point = ASSEMBLY_POINTS[edge.from]
            if (point === undefined) return true
            const { entry } = point
            return typeof entry === 'string'
                ? edge.to !== `app/modules/${target}/${entry}`
                : !entry(edge.to)
        })
        .map((edge) => `${edge.from} -> ${edge.specifier}`)

/**
 * The lines of an assembly point that import or export a module file and do not stand in a
 * block under an anchor (`// @module-imports` or `// @module-slot <name>`): a module is added and
 * removed as whole blocks under named anchors.
 */
const unanchoredModuleLines = (text: string, specifiers: readonly string[]): string[] => {
    const lines = text.split('\n')
    const isAnchor = (line: string): boolean => /^\s*\/\/ @module-(imports|slot \S+)$/.test(line)
    return lines.flatMap((line, index) => {
        if (!specifiers.some((specifier) => line.includes(`'${specifier}'`))) return []
        for (let above = index - 1; above >= 0; above--) {
            const previous = lines[above] ?? ''
            if (isAnchor(previous)) return []
            if (previous.trim() === '') break
        }
        return [line.trim()]
    })
}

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

    it('names a controller that opens a transaction', () => {
        const transaction: ImportEdge = {
            from: 'app/features/notifications/notification-controller.ts',
            to: 'database/transaction.ts',
            specifier: '#database/transaction.js',
            kind: 'import',
            typeOnly: false,
        }
        expect(offenders(isFeatureController, isRepositoryFile, [...edges, transaction])).toEqual([
            'app/features/notifications/notification-controller.ts -> #database/transaction.js',
        ])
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

    it('the database helpers are imported by their own path, never through the repositories barrel', () => {
        // A moved or renamed helper would leave the rules on it checking nothing.
        expect(DATABASE_HELPERS.filter((helper) => !files.includes(helper))).toEqual([])
        expect(
            edges
                .filter(
                    (edge) =>
                        edge.from === 'app/repositories/index.ts' &&
                        edge.to?.startsWith('database/') === true,
                )
                .map((edge) => `${edge.from} -> ${edge.specifier}`),
        ).toEqual([])
    })

    // A service imports database/transaction.ts, which imports the client: the helpers re-export
    // nothing, so the client and the tables stay out of a service's reach (the rule below).
    const helperExportOffenders = (among: readonly ImportEdge[]): string[] =>
        among
            .filter((edge) => isDatabaseHelper(edge.from) && edge.kind === 'export')
            .map((edge) => `${edge.from} -> ${edge.specifier}`)

    it('the database helpers re-export nothing', () => {
        expect(helperExportOffenders(edges)).toEqual([])
    })

    it('names a database helper that hands out the client, with or without `from`', () => {
        const helper = 'database/transaction.ts'
        const offendersOf = (...lines: string[]): string[] =>
            helperExportOffenders(extractFromText(helper, lines).edges)
        const relayed = [`${helper} -> ./db.js`]
        expect(offendersOf("export { db } from './db.js'")).toEqual(relayed)
        expect(offendersOf("export * from './db.js'")).toEqual(relayed)
        expect(offendersOf("import { db } from './db.js'", 'export { db }')).toEqual(relayed)
        expect(offendersOf("import { db } from './db.js'", 'export { db as client }')).toEqual(
            relayed,
        )
        expect(offendersOf("import { db } from './db.js'", 'export default db')).toEqual(relayed)
        expect(
            offendersOf("import { db } from './db.js'", 'export const client = db as typeof db'),
        ).toEqual(relayed)
        expect(offendersOf("import * as client from './db.js'", 'export { client }')).toEqual(
            relayed,
        )
        // Using the client is not handing it out; a local name exported is no edge.
        expect(
            offendersOf(
                "import { db } from './db.js'",
                'const timeoutMs = 1000',
                'export { timeoutMs }',
                'export const run = () => db',
                'export default timeoutMs',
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
    // http-routes.ts its routes.ts, ws-routes.ts its ws-routes.ts and the job registry its jobs.ts
    // (for a feature of a module, the module's routes.ts, ws-routes.ts and jobs.ts in their
    // place), so a service that calls a feature loads neither its HTTP nor its WS layer nor its
    // jobs.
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
                if (edge.from === FEATURE_JOB_REGISTRY && isFeatureJobs(to)) return false
                // A module's entry of a slot registers the features of its own module.
                const module = moduleOf(edge.from)
                if (module !== undefined && moduleOf(to) === module) {
                    const slotEntry = edge.from.slice(`app/modules/${module}/`.length)
                    if (slotEntry === 'routes.ts' && isFeatureHttpRoutes(to)) return false
                    if (slotEntry === 'ws-routes.ts' && isFeatureWsRoutes(to)) return false
                    if (slotEntry === 'jobs.ts' && isFeatureJobs(to)) return false
                }
                return true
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
        // A module's entry registers the routes of its own features only.
        const routesOfAnotherModule: ImportEdge = {
            from: 'app/modules/ai/routes.ts',
            to: 'app/features/support/routes.ts',
            specifier: '#app/features/support/routes.js',
            kind: 'import',
            typeOnly: false,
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
                routesOfAnotherModule,
            ]),
        ).toEqual([
            'app/features/auth/auth-service.ts -> #app/features/notifications/notification-service.js',
            `${FEATURE_JOB_REGISTRY} -> #app/features/notifications/routes.js`,
            `${FEATURE_ROUTE_TABLE} -> #app/features/notifications/jobs.js`,
            `${FEATURE_ROUTE_TABLE} -> #app/features/support/ws-routes.js`,
            `${FEATURE_WS_ROUTE_TABLE} -> #app/features/support/routes.js`,
            'app/features/auth/auth-service.ts -> #app/features/support/ws-routes.js',
            'app/modules/ai/routes.ts -> #app/features/support/routes.js',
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

    // Across features the same order holds. Another feature is entered through its index.ts, and
    // an import of it takes the layer of what it takes: each name is followed through the index's
    // `export … from` lines to the file that declares it, and the role of that file (its name, as
    // inside a feature) must be one the importer may import. A name the index does not re-export
    // by name, and a whole-module import (namespace, side effect, dynamic, `typeof import`),
    // reach every file the index imports. So a helper never takes a FEATURE's service through its
    // index; a service or a controller may. The file reached is also held to the rules of a direct
    // import (reachedEdges below): a transformer reaches no database module and no repository at
    // run time, a controller no repository, through an index as directly.
    // Scope: the walk follows index.ts files only. A file outside the features that an index
    // re-exports is classified by its folder and not followed further, and a feature helper's
    // direct imports of app/services are not restricted here (a follow-up of feat-390).
    const isFeatureIndex = (path: string): boolean => /^app\/features\/[^/]+\/index\.ts$/.test(path)
    // A file outside the features that an index re-exports is held to the role of its folder.
    const roleReached = (path: string): FeatureRole => {
        if (featureOf(path) !== undefined) return featureRoleOf(path)
        if (isRepositoryFile(path) || isDatabaseModule(path)) return 'repository'
        return path.startsWith('app/services/') ? 'service' : 'helper'
    }
    // A file reached through an index; type-only when any line on the way is (`export type`).
    interface Reached {
        readonly file: string
        readonly typeOnly: boolean
    }
    const filesThroughIndex = (
        among: readonly ImportEdge[],
        index: string,
        name: string | undefined,
        seen: ReadonlySet<string> = new Set(),
    ): Reached[] => {
        if (seen.has(index)) return []
        const visited = new Set([...seen, index])
        const out = among.filter((edge) => edge.from === index && edge.to !== undefined)
        const byName =
            name === undefined
                ? undefined
                : out
                      .filter((edge) => edge.kind === 'export')
                      .flatMap((edge) =>
                          (edge.bindings ?? [])
                              .filter((binding) => binding.local === name)
                              .map((binding) => ({ edge, imported: binding.imported })),
                      )[0]
        const via =
            byName === undefined ? out.map((edge) => ({ edge, imported: undefined })) : [byName]
        return via.flatMap(({ edge, imported }): Reached[] => {
            const to = edge.to ?? ''
            if (!isFeatureIndex(to)) return [{ file: to, typeOnly: edge.typeOnly }]
            return filesThroughIndex(among, to, imported, visited).map((reached) => ({
                file: reached.file,
                typeOnly: reached.typeOnly || edge.typeOnly,
            }))
        })
    }
    const isCrossFeatureIndexEdge = (edge: ImportEdge): boolean =>
        featureOf(edge.from) !== undefined &&
        edge.to !== undefined &&
        isFeatureIndex(edge.to) &&
        featureOf(edge.to) !== featureOf(edge.from)

    const crossFeatureLayerOffenders = (among: readonly ImportEdge[]): string[] =>
        among.filter(isCrossFeatureIndexEdge).flatMap((edge) => {
            const from = featureRoleOf(edge.from)
            const names: readonly (string | undefined)[] = edge.bindings?.map(
                (binding) => binding.imported,
            ) ?? [undefined]
            return names.flatMap((name) => {
                const above = [
                    ...new Set(
                        filesThroughIndex(among, edge.to ?? '', name).map((reached) =>
                            roleReached(reached.file),
                        ),
                    ),
                ].filter((role) => !FEATURE_LAYER_IMPORTS[from].includes(role))
                if (above.length === 0) return []
                const taken = name === undefined ? '' : ` { ${name} }`
                return [`${edge.from} (${from}) -> ${edge.specifier}${taken} (${above.join(', ')})`]
            })
        })

    // Each cross-feature import as the direct edges it amounts to: one per file it reaches, from
    // the importer, type-only when the import or a line on the way is.
    const reachedEdges = (among: readonly ImportEdge[]): ImportEdge[] =>
        among.filter(isCrossFeatureIndexEdge).flatMap((edge) =>
            (edge.bindings?.map((binding) => binding.imported) ?? [undefined]).flatMap((name) =>
                filesThroughIndex(among, edge.to ?? '', name).map((reached): ImportEdge => ({
                    from: edge.from,
                    to: reached.file,
                    specifier: `${edge.specifier}${name === undefined ? '' : ` { ${name} }`} => ${reached.file}`,
                    kind: edge.kind,
                    typeOnly: edge.typeOnly || reached.typeOnly,
                })),
            ),
        )

    // The rules on direct imports above that a feature file can break through another
    // feature's index: no repository in the answer layers, no database client or tables in a
    // service, a pure transformer, a helper without database and repositories.
    const directRuleOffenders = (among: readonly ImportEdge[]): string[] => {
        const isTransformer = (path: string): boolean =>
            path.startsWith('app/transformers/') || isFeatureTransformer(path)
        const runtimeRepository = among.filter(
            (edge) =>
                isTransformer(edge.from) &&
                edge.to !== undefined &&
                isRepositoryFile(edge.to) &&
                !edge.typeOnly,
        )
        return [
            ...offenders(
                isAnswerLayer,
                (to) => isRepositoryFile(to) || isDatabaseModule(to),
                among,
            ),
            ...offenders(
                (path) => path.startsWith('app/services/') || isFeatureService(path),
                (to) => to === 'database/db.ts' || to === 'database/schema.ts',
                among,
            ),
            ...offenders(
                isTransformer,
                (to) => to.startsWith('app/services/') || isDatabaseModule(to),
                among,
            ),
            ...runtimeRepository.map((edge) => `${edge.from} -> ${edge.specifier}`),
            ...helperOffenders(among),
        ]
    }

    // A module's index.ts relays the names of its module (another module imports nothing else of
    // it): an import of it by a feature counts as the imports of what it relays, so an import of
    // another feature's index.ts through it is held to the rules below as a direct one.
    const isModuleIndex = (path: string): boolean => /^app\/modules\/[^/]+\/index\.ts$/.test(path)
    const throughModuleIndexes = (among: readonly ImportEdge[]): ImportEdge[] =>
        among.flatMap((edge): ImportEdge[] => {
            const index = edge.to
            if (
                index === undefined ||
                !isModuleIndex(index) ||
                featureOf(edge.from) === undefined
            ) {
                return [edge]
            }
            const relays = among.filter(
                (out) => out.from === index && out.kind === 'export' && out.to !== undefined,
            )
            const relayed = (out: ImportEdge, binding?: ImportBinding): ImportEdge => ({
                ...edge,
                to: out.to,
                specifier: `${edge.specifier}${binding === undefined ? '' : ` { ${binding.local} }`} => ${out.specifier}`,
                typeOnly: edge.typeOnly || out.typeOnly,
                bindings:
                    binding === undefined
                        ? out.bindings
                        : [{ imported: binding.imported, local: binding.local }],
            })
            if (edge.bindings === undefined) return relays.map((out) => relayed(out))
            return edge.bindings.flatMap((taken) =>
                relays.flatMap((out) =>
                    (out.bindings ?? [])
                        .filter((binding) => binding.local === taken.imported)
                        .map((binding) => relayed(out, binding)),
                ),
            )
        })

    // An import through a module's index.ts is followed too (`support` takes `ai` so).
    it.runIf(HAS_SAMPLE_MODULES)("an import through a module's index.ts is a crossing", () => {
        const crossing = throughModuleIndexes(edges).filter(isCrossFeatureIndexEdge)
        expect(crossing.some((edge) => edge.specifier.startsWith('#app/modules/'))).toBe(true)
    })

    it("across features, an import of another feature's index.ts keeps the layer order", () => {
        const viaModules = throughModuleIndexes(edges)
        const crossing = viaModules.filter(isCrossFeatureIndexEdge)
        expect(crossing.length).toBeGreaterThan(0)
        // Every crossing is followed to files; an index that led nowhere would pass anything.
        expect(
            crossing
                .flatMap((edge) =>
                    (edge.bindings ?? [{ imported: undefined }]).map((binding) => ({
                        edge,
                        files: filesThroughIndex(viaModules, edge.to ?? '', binding.imported),
                    })),
                )
                .filter(({ files: reached }) => reached.length === 0)
                .map(({ edge }) => `${edge.from} -> ${edge.specifier}`),
        ).toEqual([])
        expect(crossFeatureLayerOffenders(viaModules)).toEqual([])
        expect(directRuleOffenders(reachedEdges(viaModules))).toEqual([])
    })

    // The public surface of a feature is its own services: an index that handed out a shared
    // repository or the database client would let a layer reach them past the rules above.
    const indexStoreOffenders = (among: readonly ImportEdge[]): string[] =>
        among
            .filter(
                (edge) =>
                    isFeatureIndex(edge.from) &&
                    edge.to !== undefined &&
                    (isRepositoryFile(edge.to) || isDatabaseModule(edge.to)),
            )
            .map((edge) => `${edge.from} -> ${edge.specifier}`)

    it("a feature's index.ts re-exports no repository and no database module", () => {
        expect(indexStoreOffenders(edges)).toEqual([])
    })

    it("names a store reached through another feature's index.ts", () => {
        const prompts = 'app/features/prompts/index.ts'
        const transformer = 'app/features/support/support-transformer.ts'
        const relayRepository: ImportEdge = {
            from: prompts,
            to: 'app/repositories/index.ts',
            specifier: '#app/repositories/index.js',
            kind: 'export',
            typeOnly: false,
            bindings: [
                { imported: 'usersRepository', local: 'usersRepository' },
                { imported: 'UserRow', local: 'UserRow' },
            ],
        }
        const relayDb: ImportEdge = {
            from: prompts,
            to: 'database/db.ts',
            specifier: '#database/db.js',
            kind: 'export',
            typeOnly: false,
            bindings: [{ imported: 'db', local: 'db' }],
        }
        const take = (name: string, typeOnly: boolean): ImportEdge => ({
            from: transformer,
            to: prompts,
            specifier: '#app/features/prompts/index.js',
            kind: 'import',
            typeOnly,
            bindings: [{ imported: name, local: name }],
        })
        const among = [
            ...edges,
            relayRepository,
            relayDb,
            take('usersRepository', false),
            // A row type of a repository is what a transformer may read, through an index too.
            take('UserRow', true),
            take('db', true),
        ]
        expect(indexStoreOffenders(among)).toEqual([
            `${prompts} -> #app/repositories/index.js`,
            `${prompts} -> #database/db.js`,
        ])
        expect(directRuleOffenders(reachedEdges(among))).toEqual([
            `${transformer} -> #app/features/prompts/index.js { db } => database/db.ts`,
            `${transformer} -> #app/features/prompts/index.js { usersRepository } => app/repositories/index.ts`,
        ])
    })

    // An `import()` of a computed specifier resolves to no file and would pass every rule.
    it('every dynamic import names its module with a string literal', () => {
        expect(nonLiteralImports.map((found) => `${found.from}: ${found.text}`)).toEqual([])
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

    it.runIf(HAS_SAMPLE_MODULES)(
        "names a layer that reaches a layer above it through another feature's index.ts",
        () => {
            // Both spellings of another feature's index meet at one file, so neither escapes the rule.
            const helper = 'app/features/support/support-budget.ts'
            const prompts = 'app/features/prompts/index.ts'
            expect(resolveFrom(helper, '../prompts/index.js')).toBe(prompts)
            expect(resolveFrom(helper, '#app/features/prompts/index.js')).toBe(prompts)
            const take = (
                from: string,
                to: string,
                specifier: string,
                names: readonly string[] | undefined,
                typeOnly = false,
            ): ImportEdge => ({
                from,
                to,
                specifier,
                kind: 'import',
                typeOnly,
                bindings: names?.map((name) => ({ imported: name, local: name })),
            })
            const mfa = 'app/features/mfa/index.ts'
            const helperToService = take(helper, prompts, '../prompts/index.js', ['promptService'])
            const helperToServiceAlias = take(helper, prompts, '#app/features/prompts/index.js', [
                'promptService',
            ])
            // A type counts as the file that declares it, as inside a feature.
            const helperToServiceType = take(
                'app/features/support/support-inflight-lock.ts',
                mfa,
                '#app/features/mfa/index.js',
                ['SecondStepMethod'],
                true,
            )
            // A whole-module import reaches every file of the index.
            const helperToWholeIndex = take(
                'app/features/support/support-inflight-lock.ts',
                mfa,
                '#app/features/mfa/index.js',
                undefined,
            )
            const transformerToService = take(
                'app/features/support/support-transformer.ts',
                prompts,
                '#app/features/prompts/index.js',
                ['promptService'],
            )
            const routesToService = take(
                'app/features/support/routes.ts',
                prompts,
                '#app/features/prompts/index.js',
                ['promptService'],
            )
            // Allowed: a helper takes a helper of another feature, a service and a controller its
            // service.
            const helperToHelper = take(
                'app/features/support/support-inflight-lock.ts',
                mfa,
                '#app/features/mfa/index.js',
                ['PendingOAuthLink'],
                true,
            )
            const serviceToService = take(
                'app/features/support/support-service.ts',
                prompts,
                '#app/features/prompts/index.js',
                ['promptService'],
            )
            const controllerToService = take(
                'app/features/support/support-controller.ts',
                mfa,
                '#app/features/mfa/index.js',
                ['mfaResetService'],
            )
            expect(
                crossFeatureLayerOffenders([
                    ...edges,
                    helperToService,
                    helperToServiceAlias,
                    helperToServiceType,
                    helperToWholeIndex,
                    transformerToService,
                    routesToService,
                    helperToHelper,
                    serviceToService,
                    controllerToService,
                ]),
            ).toEqual([
                `${helper} (helper) -> ../prompts/index.js { promptService } (service)`,
                `${helper} (helper) -> #app/features/prompts/index.js { promptService } (service)`,
                'app/features/support/support-inflight-lock.ts (helper) -> #app/features/mfa/index.js { SecondStepMethod } (service)',
                'app/features/support/support-inflight-lock.ts (helper) -> #app/features/mfa/index.js (service)',
                'app/features/support/support-transformer.ts (transformer) -> #app/features/prompts/index.js { promptService } (service)',
                'app/features/support/routes.ts (routes) -> #app/features/prompts/index.js { promptService } (service)',
            ])
        },
    )

    // A name re-exported by an index from another index is followed to the file that declares it.
    it("follows a name through an index that re-exports another feature's index", () => {
        const relay: ImportEdge = {
            from: 'app/features/support/index.ts',
            to: 'app/features/mfa/index.ts',
            specifier: '#app/features/mfa/index.js',
            kind: 'export',
            typeOnly: true,
            bindings: [
                { imported: 'PendingOAuthLink', local: 'RelayedLink' },
                { imported: 'SecondStepMethod', local: 'RelayedMethod' },
            ],
        }
        const take = (name: string): ImportEdge => ({
            from: 'app/features/prompts/prompt-texts.ts',
            to: 'app/features/support/index.ts',
            specifier: '#app/features/support/index.js',
            kind: 'import',
            typeOnly: true,
            bindings: [{ imported: name, local: name }],
        })
        expect(
            crossFeatureLayerOffenders([
                ...edges,
                relay,
                take('RelayedLink'),
                take('RelayedMethod'),
            ]),
        ).toEqual([
            'app/features/prompts/prompt-texts.ts (helper) -> #app/features/support/index.js { RelayedMethod } (service)',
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

// The module boundary (feat-398): the base code reaches a module only at the assembly points,
// each through the module's entry of its slot; a module reaches another only through its index.ts,
// and only one it requires. A module removed with its slot lines leaves no import behind.
describe('module boundary', () => {
    const edgeTo = (from: string, specifier: string): ImportEdge => ({
        from,
        to: resolveFrom(from, specifier),
        specifier,
        kind: 'import',
        typeOnly: false,
    })

    it('every file and folder a module names exists', () => {
        expect(
            MODULE_NAMES.flatMap((name) =>
                (MODULE_FILES[name] ?? [])
                    .filter((entry) => !files.some((file) => ownedBy(file, entry)))
                    .map((entry) => `${name}: ${entry}`),
            ),
        ).toEqual([])
        // A file belongs to one module at most.
        expect(
            files.filter(
                (file) =>
                    MODULE_NAMES.filter((name) =>
                        (MODULE_FILES[name] ?? []).some((entry) => ownedBy(file, entry)),
                    ).length > 1,
            ),
        ).toEqual([])
    })

    it('the base code imports a module only at an assembly point, through the entry of its slot', () => {
        // Every assembly point an installed module has a slot in takes something from a module:
        // a stale one would check nothing.
        const used = new Set(
            MANIFESTS.flatMap((manifest) =>
                manifest.slots
                    .filter((entry) => entry.file.startsWith(BACKEND_SRC))
                    .map((entry) => entry.file.slice(BACKEND_SRC.length)),
            ),
        )
        expect(
            Object.keys(ASSEMBLY_POINTS)
                .filter((point) => used.has(point))
                .filter(
                    (point) =>
                        !edges.some(
                            (edge) =>
                                edge.from === point &&
                                edge.to !== undefined &&
                                moduleOf(edge.to) !== undefined,
                        ),
                ),
        ).toEqual([])
        expect(moduleBoundaryOffenders(edges)).toEqual([])
    })

    it('every known exception is still taken', () => {
        expect(
            KNOWN_MODULE_EXCEPTIONS.filter(
                (exception) =>
                    !edges.some((edge) => edge.from === exception.from && edge.to === exception.to),
            ),
        ).toEqual([])
    })

    it.runIf(HAS_SAMPLE_MODULES)(
        'names an import of a module from the base code, past an entry or across modules',
        () => {
            const samples = [
                // The base code outside the assembly points, a value or a type.
                edgeTo('app/features/admin/admin-service.ts', '#app/features/support/index.js'),
                {
                    ...edgeTo('app/services/user/user-service.ts', '#app/modules/ai/index.js'),
                    typeOnly: true,
                },
                edgeTo('scripts/seed/run-seed.ts', '../../app/modules/support/seed.js'),
                // An assembly point past the entry of its slot.
                edgeTo('app/routes/http-routes.ts', '#app/features/prompts/routes.js'),
                edgeTo('app/routes/http-routes.ts', '#app/modules/ai/jobs.js'),
                edgeTo(
                    'app/scheduler/jobs/index.ts',
                    '#app/scheduler/jobs/llm-prompt-retention.js',
                ),
                edgeTo('index.ts', '#app/features/prompts/index.js'),
                // Across modules: past the index.ts, or one the module does not require.
                edgeTo(
                    'app/features/support/support-llm-service.ts',
                    '#app/services/ai/ai-provider.js',
                ),
                edgeTo('app/features/support/support-service.ts', '#app/modules/ai/routes.js'),
                edgeTo('app/features/prompts/prompt-service.ts', '#app/features/support/index.js'),
                // The tables of a module the importer does not require, or from the base code.
                edgeTo('app/features/prompts/prompt-repository.ts', '#database/modules/support.js'),
                edgeTo('app/features/admin/admin-service.ts', '#database/modules/ai.js'),
            ]
            // Each sample resolves: a typo would test nothing.
            expect(samples.filter((sample) => sample.to === undefined)).toEqual([])
            expect(moduleBoundaryOffenders([...edges, ...samples])).toEqual(
                samples.map((sample) => `${sample.from} -> ${sample.specifier}`),
            )
            // The allowed forms stay allowed.
            expect(
                moduleBoundaryOffenders([
                    edgeTo(
                        'app/features/support/support-llm-service.ts',
                        '#app/modules/ai/index.js',
                    ),
                    edgeTo('app/routes/http-routes.ts', '#app/modules/ai/routes.js'),
                    edgeTo('app/repositories/index.ts', './ai/usage/llm-usage-repository.js'),
                    // The tables of a module it requires.
                    edgeTo('app/modules/support/seed.ts', '#database/modules/ai.js'),
                ]),
            ).toEqual([])
        },
    )

    it('every assembly point holds its slots, and takes a module in blocks under its anchors', () => {
        const problems = Object.entries(ASSEMBLY_POINTS).flatMap(([point, { slots }]) => {
            const text = readFileSync(join(srcDir, point), 'utf8')
            const missing = slots
                .filter((slot) => !text.includes(`// @module-slot ${slot}\n`))
                .map((slot) => `${point}: no slot ${slot}`)
            const specifiers = edges
                .filter(
                    (edge) =>
                        edge.from === point &&
                        edge.to !== undefined &&
                        moduleOf(edge.to) !== undefined,
                )
                .map((edge) => edge.specifier)
            const loose = unanchoredModuleLines(text, specifiers).map((line) => `${point}: ${line}`)
            return [...missing, ...loose]
        })
        expect(problems).toEqual([])
    })

    it('names a module import outside the blocks under the anchors', () => {
        const specifier = '#app/modules/ai/routes.js'
        expect(
            unanchoredModuleLines(
                [
                    "import { a } from '#app/features/a/routes.js'",
                    '// @module-imports',
                    `import { aiModuleRoutes } from '${specifier}'`,
                    '',
                    `import { late } from '${specifier}'`,
                ].join('\n'),
                [specifier],
            ),
        ).toEqual([`import { late } from '${specifier}'`])
    })
})
