import ts from 'typescript'

// Static reading of test sources for factories-collisions.spec.ts and
// no-manual-user-inserts.spec.ts. The TypeScript AST, not text patterns: an aliased import or
// another quote style must not slip past, and what cannot be read is reported, not guessed.

const SCHEMA_MODULE = /(^|[/#])database\/schema(\.js)?$/

const parse = (fileName: string, text: string): ts.SourceFile =>
    ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true)

const lineOf = (sourceFile: ts.SourceFile, node: ts.Node): number =>
    sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1

const stringValue = (node: ts.Node | undefined): string | undefined =>
    node !== undefined && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
        ? node.text
        : undefined

export interface FactorySalts {
    /** The salt of every createFactories call ('' without one). */
    salts: string[]
    /** Calls whose options are not `{ salt: '<literal>' }`, with their line. */
    problems: string[]
}

/** The salts a file passes to createFactories; options it cannot read are problems. */
export function findFactorySalts(fileName: string, text: string): FactorySalts {
    const sourceFile = parse(fileName, text)
    const salts: string[] = []
    const problems: string[] = []

    const readOptions = (call: ts.CallExpression): void => {
        const options = call.arguments[1]
        if (options === undefined) {
            salts.push('')
            return
        }
        const properties = ts.isObjectLiteralExpression(options) ? options.properties : undefined
        const salt = properties?.length === 1 ? properties[0] : undefined
        const value =
            salt !== undefined &&
            ts.isPropertyAssignment(salt) &&
            ts.isIdentifier(salt.name) &&
            salt.name.text === 'salt'
                ? stringValue(salt.initializer)
                : undefined
        if (value === undefined || call.arguments.length > 2) {
            problems.push(
                `line ${String(lineOf(sourceFile, call))}: createFactories options must be { salt: '<literal>' }`,
            )
            return
        }
        salts.push(value)
    }

    const visit = (node: ts.Node): void => {
        if (
            ts.isCallExpression(node) &&
            ts.isIdentifier(node.expression) &&
            node.expression.text === 'createFactories'
        ) {
            readOptions(node)
        }
        ts.forEachChild(node, visit)
    }
    visit(sourceFile)
    return { salts, problems }
}

const unwrap = (expression: ts.Expression): ts.Expression => {
    let current = expression
    while (ts.isAwaitExpression(current) || ts.isParenthesizedExpression(current)) {
        current = current.expression
    }
    return current
}

const isSchemaImportCall = (expression: ts.Expression | undefined): boolean => {
    if (expression === undefined) return false
    const call = unwrap(expression)
    if (!ts.isCallExpression(call) || call.expression.kind !== ts.SyntaxKind.ImportKeyword) {
        return false
    }
    const specifier = stringValue(call.arguments[0])
    return specifier !== undefined && SCHEMA_MODULE.test(specifier)
}

/**
 * The lines of every `.insert(<users>)` call, where `<users>` is the `users` table of
 * `#database/schema.js` under any local name: a named import (aliased or not), a namespace
 * import (`schema.users`), or the same through `await import(...)`.
 */
export function findManualUserInserts(fileName: string, text: string): number[] {
    const sourceFile = parse(fileName, text)
    const tables = new Set<string>()
    const namespaces = new Set<string>()

    const collect = (node: ts.Node): void => {
        if (ts.isImportDeclaration(node)) {
            const specifier = stringValue(node.moduleSpecifier)
            const bindings = node.importClause?.namedBindings
            if (
                specifier !== undefined &&
                SCHEMA_MODULE.test(specifier) &&
                bindings !== undefined
            ) {
                if (ts.isNamespaceImport(bindings)) namespaces.add(bindings.name.text)
                else {
                    for (const element of bindings.elements) {
                        if ((element.propertyName ?? element.name).text === 'users') {
                            tables.add(element.name.text)
                        }
                    }
                }
            }
        }
        if (ts.isVariableDeclaration(node) && isSchemaImportCall(node.initializer)) {
            if (ts.isIdentifier(node.name)) namespaces.add(node.name.text)
            else if (ts.isObjectBindingPattern(node.name)) {
                for (const element of node.name.elements) {
                    const property = element.propertyName ?? element.name
                    if (
                        ts.isIdentifier(property) &&
                        property.text === 'users' &&
                        ts.isIdentifier(element.name)
                    ) {
                        tables.add(element.name.text)
                    }
                }
            }
        }
        ts.forEachChild(node, collect)
    }
    collect(sourceFile)

    const isUsersTable = (argument: ts.Expression | undefined): boolean => {
        if (argument === undefined) return false
        if (ts.isIdentifier(argument)) return tables.has(argument.text)
        return (
            ts.isPropertyAccessExpression(argument) &&
            ts.isIdentifier(argument.expression) &&
            namespaces.has(argument.expression.text) &&
            argument.name.text === 'users'
        )
    }

    const lines: number[] = []
    const visit = (node: ts.Node): void => {
        if (
            ts.isCallExpression(node) &&
            ts.isPropertyAccessExpression(node.expression) &&
            node.expression.name.text === 'insert' &&
            isUsersTable(node.arguments[0])
        ) {
            lines.push(lineOf(sourceFile, node))
        }
        ts.forEachChild(node, visit)
    }
    visit(sourceFile)
    return lines
}
