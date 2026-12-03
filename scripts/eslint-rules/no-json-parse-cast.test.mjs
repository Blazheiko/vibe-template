import { test } from 'node:test'

import { RuleTester } from 'eslint'
import tseslint from 'typescript-eslint'

import rule from './no-json-parse-cast.mjs'

RuleTester.it = test
RuleTester.describe = (_name, fn) => fn()

const tester = new RuleTester({ languageOptions: { parser: tseslint.parser } })

const error = [{ messageId: 'jsonParseCast' }]

tester.run('no-json-parse-cast', rule, {
    valid: [
        'const value: unknown = JSON.parse(raw)',
        'const value = JSON.parse(raw) as unknown',
        'const value = <unknown>JSON.parse(raw)',
        // a double cast is the `as unknown as` rule's business
        'const value = JSON.parse(raw) as unknown as { a: number }',
        // another parser, another object
        'const value = YAML.parse(raw) as { a: number }',
        'const value = JSON.stringify(raw) as string',
        'const value = (JSON.parse(raw) as unknown) satisfies unknown',
    ],
    invalid: [
        { code: 'const value = JSON.parse(raw) as { a: number }', errors: error },
        { code: 'const value = JSON.parse(raw) as Record<string, string>', errors: error },
        { code: 'const value = <{ a: number }>JSON.parse(raw)', errors: error },
        { code: 'const a = (JSON.parse(raw) as { a?: unknown }).a', errors: error },
        { code: 'const value = JSON.parse(raw, reviver) as object', errors: error },
        { code: 'const value = JSON.parse(raw) as any', errors: error },
        { code: 'const value = JSON.parse(raw) as never', errors: error },
    ],
})
