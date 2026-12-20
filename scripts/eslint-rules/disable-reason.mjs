// disable-reason: a directive that turns off one of the listed rules (by default
// @typescript-eslint/no-unsafe-type-assertion) says why, after ` -- `. Such a rule has a ratchet
// (eslint-suppressions.json, docs/quality/code-quality-gaps.md "P1. Небезпечні приведення
// типів"): a file leaves the ratchet only by fixing the code or by a disable whose reason a
// reviewer can weigh. A directive without a rule list turns off every rule, the listed ones
// included, so it needs a reason too. This rule is the editor's quick feedback, not the guarantee:
// a bare block `/* eslint-disable */` also turns off this rule and hides its report. The guarantee
// is the directive check of scripts/eslint-guard.test.mjs, outside ESLint, which requires a rule
// list and a reason on every disable directive. No type information is needed.

const DEFAULT_RULES = ['@typescript-eslint/no-unsafe-type-assertion']

// The directive forms ESLint reads in a line or a block comment; the description starts at the
// first run of two or more dashes with white space around it, as in ESLint itself.
const DIRECTIVE = /^\s*(eslint-disable(?:-next-line|-line)?)(?:\s+([\s\S]*))?$/
const DESCRIPTION = /\s-{2,}\s/

/** @type {import('eslint').Rule.RuleModule} */
const rule = {
    meta: {
        type: 'problem',
        docs: {
            description:
                'Require a reason (` -- why`) on a directive that disables a ratcheted rule',
        },
        messages: {
            noReason:
                '{{directive}} turns off {{rule}} without a reason: add ` -- <why the assertion holds>`, or fix the code.',
        },
        schema: [
            {
                type: 'object',
                properties: { rules: { type: 'array', items: { type: 'string' } } },
                additionalProperties: false,
            },
        ],
    },
    create(context) {
        const watched = context.options[0]?.rules ?? DEFAULT_RULES
        return {
            Program() {
                for (const comment of context.sourceCode.getAllComments()) {
                    const match = DIRECTIVE.exec(comment.value)
                    if (match === null) continue
                    const [, directive, rest = ''] = match
                    const split = DESCRIPTION.exec(rest)
                    const list = split === null ? rest : rest.slice(0, split.index)
                    const reason = split === null ? '' : rest.slice(split.index + split[0].length)
                    if (reason.trim() !== '') continue
                    const named = list
                        .split(',')
                        .map((name) => name.trim())
                        .filter((name) => name !== '')
                    const hit =
                        named.length === 0
                            ? watched[0]
                            : named.find((name) => watched.includes(name))
                    if (hit === undefined) continue
                    context.report({
                        loc: comment.loc ?? { line: 1, column: 0 },
                        messageId: 'noReason',
                        data: { directive, rule: named.length === 0 ? 'every rule' : hit },
                    })
                }
            },
        }
    },
}

export default rule
