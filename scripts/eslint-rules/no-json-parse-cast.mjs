// no-json-parse-cast (feat-325): `JSON.parse(raw) as T` takes the shape of external JSON
// (storage, Redis, a file) on trust. Parse into `unknown` instead, with `parseJson` of
// `shared/utils` (broken JSON is `undefined`, no exception) or `JSON.parse(raw) as unknown`, and
// narrow the value with a check or a decoder before use. A bare `JSON.parse(raw)` is left alone:
// it gives `any`, which the `no-unsafe-*` rules already catch. `JSON.parse(raw) as unknown as T`
// is a double cast, a matter of the `as unknown as` rule, not of this one.
//
// It is the `no-restricted-syntax` selector of docs/plan/typescript-hardening-2-spec.md (feat-325)
// as a rule of its own: a later config block that sets `no-restricted-syntax` for a file
// replaces the options of an earlier one, so the ban would have to be repeated in every such
// block (the Redis expiry block of the root config, the frontend's own block) and would vanish
// silently from a new one. Tests are left out in the configs. No type information is needed.

const SELECTOR =
    ":matches(TSAsExpression, TSTypeAssertion)[expression.type='CallExpression'][expression.callee.object.name='JSON'][expression.callee.property.name='parse']"

/** @type {import('eslint').Rule.RuleModule} */
const rule = {
    meta: {
        type: 'problem',
        docs: { description: 'Disallow `JSON.parse(...) as T`: parse into unknown and narrow' },
        messages: {
            jsonParseCast:
                'Do not cast JSON.parse: read external JSON with parseJson from shared/utils (or `JSON.parse(raw) as unknown`) and narrow it with a check or a decoder (feat-325).',
        },
        schema: [],
    },
    create(context) {
        return {
            /** @param {any} node */
            [SELECTOR](node) {
                if (node.typeAnnotation.type === 'TSUnknownKeyword') return
                context.report({ node, messageId: 'jsonParseCast' })
            },
        }
    },
}

export default rule
