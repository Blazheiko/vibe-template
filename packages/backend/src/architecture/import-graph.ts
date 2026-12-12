import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

// The import graph of the backend sources, for the architecture specs. Static: no module is
// loaded. One ts.Program over the backend tsconfig, imports read from the AST and resolved with
// ts.resolveModuleName, so the `#app/...` aliases and relative paths meet at the same file.
// Not part of the build (tsconfig.build.json) and not in the graph it collects.
export const packageRoot = fileURLToPath(new URL('../../', import.meta.url))
export const srcDir = join(packageRoot, 'src')
/** The module manifests, modules/<name>/module.json at the repository root. */
export const MODULES_DIR = join(packageRoot, '../../modules')

// `mock`: a module a spec names to the test runner (`vi.mock`, `vi.importActual`): read for
// specs only (extractTestImports), shipped code has no such calls.
export type ImportKind = 'import' | 'export' | 'dynamic' | 'import-type-node' | 'mock'

export interface ImportEdge {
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

export interface ImportBinding {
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

// src/test-support (helpers of the specs, a PG/Redis test client) and src/architecture (these
// checks and this collector) are test code and are left out of the graph the way
// tsconfig.build.json leaves them out of the build: the layer rules and the cycle check are about
// the code that ships.
const isTestFile = (path: string): boolean =>
    /\.(spec|test)\.ts$/.test(path) ||
    path.startsWith('test-support/') ||
    path.startsWith('architecture/')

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
// would escape every rule on the graph (layering.spec.ts keeps the backend free of them).
export interface NonLiteralImport {
    readonly from: string
    readonly text: string
}

/**
 * The import edges of one source file, read from its AST. `resolve` turns a specifier into a
 * path under src (undefined outside it). Shared by collectImports and extractFromText.
 */
export const extractImports = (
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
    ): void => {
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

// The calls of the test runner that name a module by its specifier: a module a spec replaces
// (`vi.mock`, `vi.doMock`) or loads past its replacement (`vi.importActual`, `vi.importMock`).
const MODULE_CALLS: ReadonlySet<string> = new Set(['mock', 'doMock', 'importActual', 'importMock'])

const moduleCallOf = (node: ts.Node): ts.CallExpression | undefined =>
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    ts.isIdentifier(node.expression.expression) &&
    node.expression.expression.text === 'vi' &&
    MODULE_CALLS.has(node.expression.name.text)
        ? node
        : undefined

/**
 * The import edges of a spec: those of extractImports, plus a `mock` edge for every module the
 * spec names to the test runner (`vi.mock('#app/x.js', …)`, `vi.importActual('…')`). A
 * specifier that is no string literal (a template literal without substitutions is one) goes to
 * `nonLiteral`; `vi.mock(import('…'))` is already a dynamic edge, any other call
 * (`vi.mock(resolveTarget(), …)`) is non-literal.
 */
export const extractTestImports = (
    sourceFile: ts.SourceFile,
    from: string,
    resolve: (literal: ts.StringLiteralLike) => string | undefined,
): { edges: ImportEdge[]; nonLiteral: NonLiteralImport[] } => {
    const { edges, nonLiteral } = extractImports(sourceFile, from, resolve)
    const visit = (node: ts.Node): void => {
        const call = moduleCallOf(node)
        const argument = call?.arguments[0]
        if (call !== undefined && argument !== undefined) {
            if (ts.isStringLiteralLike(argument)) {
                edges.push({
                    from,
                    to: resolve(argument),
                    specifier: argument.text,
                    kind: 'mock',
                    typeOnly: false,
                })
            } else if (
                !ts.isCallExpression(argument) ||
                argument.expression.kind !== ts.SyntaxKind.ImportKeyword
            ) {
                nonLiteral.push({ from, text: call.getText(sourceFile) })
            }
        }
        ts.forEachChild(node, visit)
    }
    ts.forEachChild(sourceFile, visit)
    return { edges, nonLiteral }
}

const createSourceProgram = (): ts.Program =>
    ts.createProgram({
        rootNames: config.fileNames,
        options: { ...options, noResolve: true, noLib: true, types: [] },
    })

const resolverFor =
    (sourceFile: ts.SourceFile) =>
    (literal: ts.StringLiteralLike): string | undefined =>
        resolveImport(
            literal.text,
            sourceFile.fileName,
            // The argument of a `vi.mock` call carries no parent in a program without a binder;
            // the specs are ES modules.
            (literal.parent as ts.Node | undefined) === undefined
                ? ts.ModuleKind.ESNext
                : ts.getModeForUsageLocation(sourceFile, literal, options),
        )

/**
 * The import edges of the specs and test files (`*.spec.ts`, `*.test.ts`) under src whose path
 * `include` accepts, by extractTestImports. Apart from collectImports: the layer rules are about
 * the shipped code, a rule on specs asks for them by name.
 */
export const collectTestImports = (
    include: (path: string) => boolean,
): { edges: ImportEdge[]; files: string[]; nonLiteralImports: NonLiteralImport[] } => {
    const edges: ImportEdge[] = []
    const files: string[] = []
    const nonLiteralImports: NonLiteralImport[] = []
    for (const sourceFile of createSourceProgram().getSourceFiles()) {
        const from = toSrcPath(sourceFile.fileName)
        if (from === undefined || sourceFile.isDeclarationFile) continue
        if (!/\.(spec|test)\.ts$/.test(from) || !include(from)) continue
        files.push(from)
        const found = extractTestImports(sourceFile, from, resolverFor(sourceFile))
        edges.push(...found.edges)
        nonLiteralImports.push(...found.nonLiteral)
    }
    return { edges, files, nonLiteralImports }
}

export const collectImports = (): {
    edges: ImportEdge[]
    files: string[]
    nonLiteralImports: NonLiteralImport[]
} => {
    // One program over the backend sources. Imports are resolved below, by hand, so
    // dependencies and lib files are never loaded or type-checked.
    const program = createSourceProgram()
    const edges: ImportEdge[] = []
    const files: string[] = []
    const nonLiteralImports: NonLiteralImport[] = []

    for (const sourceFile of program.getSourceFiles()) {
        const from = toSrcPath(sourceFile.fileName)
        // A declaration file under src (vendor/types/types.d.ts: the core's types) is source
        // the rules hold to like any other: a type it imports is an edge. Files outside src
        // (packages, lib) give no path and are never here.
        if (from === undefined || isTestFile(from)) continue
        files.push(from)
        const found = extractImports(sourceFile, from, resolverFor(sourceFile))
        edges.push(...found.edges)
        nonLiteralImports.push(...found.nonLiteral)
    }
    return { edges, files, nonLiteralImports }
}

// Resolves a specifier written in the file `from` (a path under src) as the collector does.
export const resolveFrom = (from: string, specifier: string): string | undefined =>
    resolveImport(specifier, join(srcDir, from), ts.ModuleKind.ESNext)

const sourceOfText = (from: string, lines: readonly string[]): ts.SourceFile =>
    ts.createSourceFile(
        join(srcDir, from),
        lines.join('\n'),
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TS,
    )

// The collector run on source text, as if the text were the file `from`.
export const extractFromText = (
    from: string,
    lines: readonly string[],
): { edges: ImportEdge[]; nonLiteral: NonLiteralImport[] } =>
    extractImports(sourceOfText(from, lines), from, (literal) => resolveFrom(from, literal.text))

// The spec collector run on source text, as if the text were the spec `from`.
export const extractTestFromText = (
    from: string,
    lines: readonly string[],
): { edges: ImportEdge[]; nonLiteral: NonLiteralImport[] } =>
    extractTestImports(sourceOfText(from, lines), from, (literal) =>
        resolveFrom(from, literal.text),
    )
