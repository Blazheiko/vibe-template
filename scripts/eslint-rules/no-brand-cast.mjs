// no-brand-cast (feat-263, ADR 0007 Р10): a value becomes a branded type (UserId, PasskeyId,
// EntityId…) only in a constructor module or through a schema, never by an `as` / `<T>` cast in
// the code that uses it. The rule asks the type checker for the final type of the cast, so an
// alias (`type X = UserId`), a renamed import or `as unknown as UserId` is caught, and a new brand
// needs no list: a brand is any type with the `' brand'` property of `Brand<T, Id>`
// (packages/shared/src/brand). It looks at the cast type and the members of its unions and
// intersections, not into the fields of an object type: `row as Row` of a row with branded
// columns is a cast of a row, not of an id. Constructor modules and tests are left out by the rule
// itself (CONSTRUCTOR_MODULES, TEST_FILES below).
//
// feat-315: except when the cast value is `any` or `unknown` (a parsed JSON record, a Redis
// value, `x as unknown as T`): then a brand in a field of the cast type, down to six levels of
// fields (MAX_FIELD_DEPTH, feat-320), is a brand taken on trust, and is reported too. Such a value
// gets its brands through a check (a type predicate, a schema), not through `as`. A brand deeper
// than that is not looked for: no record of this code nests that far.
//
// feat-327 (stage 2), two more reports:
// - brandPredicate: a type predicate (`v is T`, `asserts v is T`) written on a function or a
//   method, where T is branded or has a brand in its fields (the walk above), and the checked
//   parameter lacks one of those brands. Brands are compared by id (the `Id` of `Brand<T, Id>`,
//   feat-331), so a guard that swaps one brand for another (`(v: RawToken): v is TokenHash`, a
//   record whose `email: string` becomes `NormalizedEmail`) is reported too. Such a guard brands
//   a value as surely as a cast does, so it lives in a constructor module (CONSTRUCTOR_MODULES). A
//   guard that only narrows a value that already carries every brand of T
//   (`(v: UserId | null): v is UserId`) creates nothing and is allowed.
//   Only a written predicate is looked at: one TypeScript infers from a body calls a guard that
//   is checked where it is written.
// - unknownDoubleCast: `x as unknown as T` (or `<T><unknown>x`) turns off the check of the cast,
//   so it stays only with a reason: `// eslint-disable-next-line local/no-brand-cast -- <why>`.
//   A directive that disables this rule without the `-- <why>` part is reported as
//   missingReason (only for the next-line form: an `eslint-disable-line` or a block directive
//   hides a report on its own line, so those forms cannot be checked and are not used).
//
// The modules allowed to brand and the test files are decided here, from the file name, not by
// `ignores` of each config, so every package reads one list. Tests report nothing: they build
// fixtures by casting.

/**
 * The constructor modules: the places a branded value is made. Each pattern is matched against
 * the file path with `/` separators.
 * - shared/src/brand: `Brand<T, Id>`, the time and id helpers (nowUnixMs, isValidEntityId).
 * - shared/src/brands: the shared id and primitive brands with their guards and parsers
 *   (ids.ts, primitives.ts, wire.ts).
 * - backend/src/app/domain: the backend's own brands (ids, email, secrets, wire forms).
 * - backend/src/database/ids.ts: the brand of an id read back from a Drizzle column.
 * - frontend/src/utils/ws-payload-guards.ts: the WS payload guards, hand-written twins of the
 *   ArkType broadcast schemas (which brand their ids) kept out of the bundle; checked against
 *   those schemas by ws-payload-guards.spec.ts.
 * @type {readonly RegExp[]}
 */
export const CONSTRUCTOR_MODULES = [
    /\/packages\/shared\/src\/brands?\//,
    /\/packages\/backend\/src\/app\/domain\//,
    /\/packages\/backend\/src\/database\/ids\.ts$/,
    /\/packages\/frontend\/src\/utils\/ws-payload-guards\.ts$/,
]

/**
 * Test code: unit and Playwright tests and their helpers. Nothing is reported there.
 * @type {readonly RegExp[]}
 */
export const TEST_FILES = [
    /\.(spec|test)\.[cm]?tsx?$/,
    /\/__tests__\//,
    /\/packages\/backend\/src\/test-support\//,
    /\/packages\/[^/]+\/e2e(-[^/]+)?\//,
]

const RULE_NAME = 'no-brand-cast'

import ts from 'typescript'

const BRAND_KEY = ' brand'

/**
 * A generic instance (`Promise<X>`, `X[]`, `[X]`): its type arguments are its elements. The flags
 * come from the installed compiler: their numbers changed between TypeScript 5 and 6.
 * @param {import('typescript').Type} type
 * @returns {type is import('typescript').TypeReference}
 */
const isTypeReference = (type) => {
    if ((type.flags & ts.TypeFlags.Object) === 0) return false
    const object = /** @type {import('typescript').ObjectType} */ (type)
    return (object.objectFlags & ts.ObjectFlags.Reference) !== 0
}

/** @type {import('eslint').Rule.RuleModule} */
const rule = {
    meta: {
        type: 'problem',
        docs: {
            description: 'Disallow casts to a branded type outside its constructor module',
        },
        messages: {
            brandCast:
                "Cast to the branded type '{{type}}': brand a value through its constructor (app/domain, shared/brand) or a schema, not with a cast (ADR 0007).",
            brandPredicate:
                "Type predicate to the branded type '{{type}}' outside a constructor module: a guard brands a value like a cast does; put it next to the brand (shared/brand, shared/brands, app/domain) or narrow with one of those guards (ADR 0007).",
            unknownDoubleCast:
                "'as unknown as {{type}}' turns off the type check of the cast: rewrite it, or keep it with a reason (// eslint-disable-next-line local/no-brand-cast -- <reason>).",
            missingReason:
                "A directive that disables no-brand-cast needs a reason: '-- <why the cast is safe>'.",
        },
        schema: [],
    },
    create(context) {
        const filename = context.filename.replaceAll('\\', '/')
        if (TEST_FILES.some((pattern) => pattern.test(filename))) return {}
        const isConstructorModule = CONSTRUCTOR_MODULES.some((pattern) => pattern.test(filename))
        const services = context.sourceCode.parserServices
        if (services?.program === undefined || services.program === null) return {}
        const checker = services.program.getTypeChecker()

        /**
         * feat-271: also the element of a container that holds the brand (an array, a tuple, a
         * Promise, a Set, a Map, a Record or another generic type argument, through its index
         * signatures) and the constraint of a type parameter (`<T extends UserId | null>(v) => v
         * as T`). Fields of an object type stay out (see the header).
         * @param {import('typescript').Type} type
         * @param {Set<import('typescript').Type>} seen
         * @returns {boolean}
         */
        const isBranded = (type, seen = new Set()) => {
            if (seen.has(type)) return false
            seen.add(type)
            if (type.isUnion() || type.isIntersection()) {
                if (checker.getPropertyOfType(type, BRAND_KEY) !== undefined) return true
                return type.types.some((member) => isBranded(member, seen))
            }
            if (type.isTypeParameter()) {
                const constraint = checker.getBaseConstraintOfType(type)
                return (
                    constraint !== undefined && constraint !== type && isBranded(constraint, seen)
                )
            }
            if (checker.getPropertyOfType(type, BRAND_KEY) !== undefined) return true
            const args = isTypeReference(type) ? checker.getTypeArguments(type) : []
            if (args.some((arg) => isBranded(arg, seen))) return true
            return checker.getIndexInfosOfType(type).some((info) => isBranded(info.type, seen))
        }

        /**
         * How many levels of fields are looked into: a brand in the sixth is reported, one in the
         * seventh is not (pinned by the rule tests, feat-320). Deep enough for a record with nested
         * objects; a cycle is cut by `seen`.
         */
        const MAX_FIELD_DEPTH = 6

        /**
         * feat-315: a brand anywhere in the type: itself, its containers (isBranded) or the type
         * of any of its properties, recursively.
         * @param {import('typescript').Type} type
         * @param {number} depth
         * @param {Map<import('typescript').Type, number>} seen the deepest walk of each type so
         *     far: a type is walked again only with more depth left (feat-318), so one first met
         *     near the depth limit is still walked when it comes again near the top.
         * @returns {boolean}
         */
        const hasBrandInFields = (type, depth = MAX_FIELD_DEPTH, seen = new Map()) => {
            if (isBranded(type)) return true
            if (depth === 0 || (seen.get(type) ?? -1) >= depth) return false
            seen.set(type, depth)
            if (type.isUnion() || type.isIntersection()) {
                return type.types.some((member) => hasBrandInFields(member, depth, seen))
            }
            if (type.isTypeParameter()) {
                const constraint = checker.getBaseConstraintOfType(type)
                return (
                    constraint !== undefined &&
                    constraint !== type &&
                    hasBrandInFields(constraint, depth, seen)
                )
            }
            if ((type.flags & ts.TypeFlags.Object) === 0) return false
            // A function, a class or a library object with methods (a schema, a table, a
            // transaction) is not a record: its members are behaviour, not stored fields.
            if (type.getCallSignatures().length > 0 || type.getConstructSignatures().length > 0) {
                return false
            }
            const args = isTypeReference(type) ? checker.getTypeArguments(type) : []
            if (args.some((arg) => hasBrandInFields(arg, depth - 1, seen))) return true
            if (
                checker
                    .getIndexInfosOfType(type)
                    .some((info) => hasBrandInFields(info.type, depth - 1, seen))
            ) {
                return true
            }
            return checker.getPropertiesOfType(type).some((property) => {
                if ((property.flags & ts.SymbolFlags.Method) !== 0) return false
                return hasBrandInFields(checker.getTypeOfSymbol(property), depth - 1, seen)
            })
        }

        /**
         * feat-331: the brand ids of a brand property: the `Id` of its `[T, Id]` tuple (a literal
         * by its value, any other type by itself). The property of an intersection of brands has
         * an intersection of tuples. A shape that is not such a tuple counts as one id of its own.
         * @param {import('typescript').Type} tuple
         * @param {Set<unknown>} ids
         */
        const addBrandIds = (tuple, ids) => {
            if (tuple.isUnion() || tuple.isIntersection()) {
                for (const member of tuple.types) addBrandIds(member, ids)
                return
            }
            const id = isTypeReference(tuple) ? checker.getTypeArguments(tuple)[1] : undefined
            if (id === undefined) ids.add(tuple)
            else ids.add(id.isLiteral() ? `literal:${String(id.value)}` : id)
        }

        /**
         * feat-331: the ids of every brand isBranded and hasBrandInFields find in a type: the
         * type, its members, containers and type parameter constraints, and its fields down to
         * MAX_FIELD_DEPTH, walked the same way.
         * @param {import('typescript').Type} type
         * @param {Set<unknown>} ids
         * @param {number} depth
         * @param {Map<import('typescript').Type, number>} seen
         * @returns {Set<unknown>}
         */
        const collectBrandIds = (
            type,
            ids = new Set(),
            depth = MAX_FIELD_DEPTH,
            seen = new Map(),
        ) => {
            if ((seen.get(type) ?? -1) >= depth) return ids
            seen.set(type, depth)
            if (type.isUnion() || type.isIntersection()) {
                for (const member of type.types) collectBrandIds(member, ids, depth, seen)
                return ids
            }
            if (type.isTypeParameter()) {
                const constraint = checker.getBaseConstraintOfType(type)
                if (constraint !== undefined && constraint !== type) {
                    collectBrandIds(constraint, ids, depth, seen)
                }
                return ids
            }
            const brand = checker.getPropertyOfType(type, BRAND_KEY)
            if (brand !== undefined) addBrandIds(checker.getTypeOfSymbol(brand), ids)
            // A container's elements are walked at the same depth (isBranded finds a brand in
            // them at any depth), its fields one level down.
            const args = isTypeReference(type) ? checker.getTypeArguments(type) : []
            for (const arg of args) collectBrandIds(arg, ids, depth, seen)
            for (const info of checker.getIndexInfosOfType(type)) {
                collectBrandIds(info.type, ids, depth, seen)
            }
            if (depth === 0 || (type.flags & ts.TypeFlags.Object) === 0) return ids
            if (type.getCallSignatures().length > 0 || type.getConstructSignatures().length > 0) {
                return ids
            }
            for (const property of checker.getPropertiesOfType(type)) {
                if ((property.flags & ts.SymbolFlags.Method) !== 0) continue
                if (property.getName() === BRAND_KEY) continue
                collectBrandIds(checker.getTypeOfSymbol(property), ids, depth - 1, seen)
            }
            return ids
        }

        /** @param {import('typescript').Type} type */
        const isAnyOrUnknown = (type) =>
            (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0

        /**
         * The cast value is `any` or `unknown`: nothing about its fields is known. feat-327: so is
         * a value of type `object` or a record of unknown values (`Record<string, unknown>`, an
         * object type with no properties and only index signatures of `any` / `unknown`), the
         * type of a value narrowed by `typeof v === 'object'`. Measured before it was added: no
         * report in any package. A step through `as unknown` (`table as unknown as Table`) is
         * looked through: a value of a known type cast that way is a type-system workaround, not
         * data of unknown shape (and it is reported as unknownDoubleCast).
         */
        const isOpaque = (/** @type {any} */ expression) => {
            let source = expression
            while (source.type === 'TSAsExpression' || source.type === 'TSTypeAssertion') {
                source = source.expression
            }
            const type = checker.getTypeAtLocation(services.esTreeNodeToTSNodeMap.get(source))
            if (isAnyOrUnknown(type) || (type.flags & ts.TypeFlags.NonPrimitive) !== 0) return true
            if ((type.flags & ts.TypeFlags.Object) === 0) return false
            if (checker.getPropertiesOfType(type).length > 0) return false
            const indexInfos = checker.getIndexInfosOfType(type)
            return indexInfos.length > 0 && indexInfos.every((info) => isAnyOrUnknown(info.type))
        }

        /** `x as unknown as T`: the inner step is a cast to `unknown`. */
        const isUnknownDoubleCast = (/** @type {any} */ node) => {
            const inner = node.expression
            return (
                (inner.type === 'TSAsExpression' || inner.type === 'TSTypeAssertion') &&
                inner.typeAnnotation.type === 'TSUnknownKeyword'
            )
        }

        /** @param {any} node */
        const check = (node) => {
            const annotation = node.typeAnnotation
            if (
                annotation.type === 'TSTypeReference' &&
                annotation.typeName.type === 'Identifier' &&
                annotation.typeName.name === 'const'
            ) {
                return
            }
            // The text of the annotation, not checker.typeToString(): printing a type from another
            // module asks TypeScript for a module specifier, which throws for some programs (seen
            // in CI on the RuleTester fixtures).
            const data = { type: context.sourceCode.getText(annotation) }
            if (!isConstructorModule) {
                const tsNode = services.esTreeNodeToTSNodeMap.get(annotation)
                const type = checker.getTypeFromTypeNode(tsNode)
                if (isBranded(type) || (isOpaque(node.expression) && hasBrandInFields(type))) {
                    context.report({ node, messageId: 'brandCast', data })
                    return
                }
            }
            if (isUnknownDoubleCast(node)) {
                context.report({ node, messageId: 'unknownDoubleCast', data })
            }
        }

        /**
         * A written type predicate. The type of the checked parameter decides whether the guard
         * makes a brand (from `unknown`, a string, a plain record) or only narrows one that is
         * already there (`UserId | null`).
         * @param {any} node
         */
        const checkPredicate = (node) => {
            if (isConstructorModule || node.typeAnnotation === null) return
            const predicate = /** @type {import('typescript').TypePredicateNode} */ (
                services.esTreeNodeToTSNodeMap.get(node)
            )
            const type = checker.getTypeFromTypeNode(predicate.type)
            if (!hasBrandInFields(type)) return
            const signature = predicate.parent
            if (ts.isIdentifier(predicate.parameterName) && 'parameters' in signature) {
                const name = predicate.parameterName.text
                const parameter = signature.parameters.find(
                    (candidate) => ts.isIdentifier(candidate.name) && candidate.name.text === name,
                )
                if (parameter !== undefined) {
                    // feat-331: every brand of the target is already on the parameter, by id: a
                    // guard from RawToken to TokenHash swaps one brand for another and is a
                    // brand made outside its module.
                    const has = collectBrandIds(checker.getTypeAtLocation(parameter))
                    const wanted = collectBrandIds(type)
                    if ([...wanted].every((id) => has.has(id))) return
                }
            }
            context.report({
                node,
                messageId: 'brandPredicate',
                data: { type: context.sourceCode.getText(node.typeAnnotation.typeAnnotation) },
            })
        }

        /**
         * `eslint-disable-next-line local/no-brand-cast` without `-- <reason>`: the report it
         * hides is on the next line, so a report on the directive itself is not hidden.
         */
        const checkDirectives = () => {
            for (const comment of context.sourceCode.getAllComments()) {
                // The separator of the reason is ESLint's own (`\s-{2,}\s`), and a bare `--` at
                // the end (feat-331) separates an empty reason.
                const match = /^\s*eslint-disable-next-line\s+([\s\S]*)$/.exec(comment.value)
                if (match === null) continue
                const [rules = '', reason] = match[1].split(/\s-{2,}(?:\s|$)/u)
                const names = rules.split(',').map((name) => name.trim())
                if (!names.some((name) => name.endsWith(`/${RULE_NAME}`))) continue
                if (reason === undefined || reason.trim() === '') {
                    context.report({ loc: comment.loc, messageId: 'missingReason' })
                }
            }
        }

        return {
            Program: checkDirectives,
            TSAsExpression: check,
            TSTypeAssertion: check,
            TSTypePredicate: checkPredicate,
        }
    },
}

export default rule
