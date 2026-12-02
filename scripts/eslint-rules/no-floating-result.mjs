// no-floating-result (feat-326, ADR 0004): a better-result Result that is computed and dropped is
// an expected error nobody handled (a forbidden, a conflict, a rate limit). The rule reports a
// Result, or the awaited value of a Promise of one, that stands as an expression statement or
// under `void`. A Result is found by the declaration of its type, not by a name: an instance of
// the Ok or Err class declared in the better-result package (or in an ambient
// `declare module 'better-result'`, as in the rule tests), so AppResult, any other alias and a
// renamed import are all caught. A union is a Result when one of its members is (an optional call
// gives `AppResult<T> | undefined`); so is an intersection, and a type parameter whose constraint
// is one (feat-331). A Result dropped on purpose carries an
// `eslint-disable-next-line local/no-floating-result -- <reason>`.

import ts from 'typescript'

const PACKAGE = 'better-result'
const CLASSES = new Set(['Ok', 'Err'])
const PACKAGE_PATH = /[\\/]node_modules[\\/]better-result[\\/]/

/**
 * The declaration is in better-result: a file of the installed package, or the body of an ambient
 * `declare module 'better-result'`.
 * @param {import('typescript').Declaration} declaration
 * @returns {boolean}
 */
const isFromPackage = (declaration) => {
    if (PACKAGE_PATH.test(declaration.getSourceFile().fileName)) return true
    for (let node = declaration.parent; node !== undefined; node = node.parent) {
        if (ts.isModuleDeclaration(node) && ts.isStringLiteral(node.name)) {
            return node.name.text === PACKAGE
        }
    }
    return false
}

/** @type {import('eslint').Rule.RuleModule} */
const rule = {
    meta: {
        type: 'problem',
        docs: {
            description: 'Disallow a better-result Result that is computed and dropped',
        },
        messages: {
            floatingResult:
                'This Result is dropped: handle its error (assign it, return it, check isErr() or match it). An intentional drop carries an eslint-disable comment with the reason (ADR 0004).',
        },
        schema: [],
    },
    create(context) {
        const services = context.sourceCode.parserServices
        if (services?.program === undefined || services.program === null) return {}
        const checker = services.program.getTypeChecker()

        /**
         * feat-331: an intersection is a Result when one of its members is, and a type parameter
         * when its constraint is (`<R extends AppResult<void>>(fn: () => R) => { fn() }`); an
         * unconstrained one is not. `seen` cuts a cycle through constraints.
         * @param {import('typescript').Type} type
         * @param {Set<import('typescript').Type>} seen
         * @returns {boolean}
         */
        const isResult = (type, seen = new Set()) => {
            if (seen.has(type)) return false
            seen.add(type)
            if (type.isUnion() || type.isIntersection()) {
                return type.types.some((member) => isResult(member, seen))
            }
            if (type.isTypeParameter()) {
                const constraint = checker.getBaseConstraintOfType(type)
                return constraint !== undefined && constraint !== type && isResult(constraint, seen)
            }
            const symbol = type.getSymbol()
            if (symbol === undefined || !CLASSES.has(symbol.getName())) return false
            return (symbol.getDeclarations() ?? []).some(isFromPackage)
        }

        /** @param {any} node */
        const check = (node) => {
            const tsNode = services.esTreeNodeToTSNodeMap.get(node)
            const type = checker.getTypeAtLocation(tsNode)
            const awaited = checker.getAwaitedType(type)
            if (isResult(type) || (awaited !== undefined && isResult(awaited))) {
                context.report({ node, messageId: 'floatingResult' })
            }
        }

        return {
            /** @param {any} node */
            ExpressionStatement(node) {
                // `x = make()` keeps the Result; the type of the assignment is still the Result.
                if (node.expression.type === 'AssignmentExpression') return
                check(node.expression)
            },
            /** @param {any} node */
            'UnaryExpression[operator="void"]'(node) {
                check(node.argument)
            },
        }
    },
}

export default rule
