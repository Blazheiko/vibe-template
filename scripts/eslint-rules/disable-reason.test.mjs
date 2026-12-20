import { test } from 'node:test'

import { RuleTester } from 'eslint'
import tseslint from 'typescript-eslint'

import rule from './disable-reason.mjs'

RuleTester.it = test
RuleTester.describe = (_name, fn) => fn()

// The plugin is loaded so ESLint knows the rule the directives name.
const tester = new RuleTester({
    languageOptions: { parser: tseslint.parser },
    plugins: { '@typescript-eslint': tseslint.plugin },
})

const RULE = '@typescript-eslint/no-unsafe-type-assertion'
const error = [{ messageId: 'noReason' }]

tester.run('disable-reason', rule, {
    valid: [
        `// eslint-disable-next-line ${RULE} -- validated by the schema above\nconst a = b`,
        `const a = b // eslint-disable-line ${RULE} -- the cache holds only these`,
        `/* eslint-disable ${RULE} -- generated declarations */\nconst a = b`,
        `// eslint-disable-next-line no-console, ${RULE} --- reason after three dashes\nconst a = b`,
        // another rule is not this rule's business
        '// eslint-disable-next-line no-console\nconsole.log(1)',
        '/* eslint-disable @typescript-eslint/no-explicit-any */\nconst a = b',
        // not a directive
        `// see ${RULE} in eslint.config.ts\nconst a = b`,
        `// eslint-enable ${RULE}\nconst a = b`,
        // the rule list is configurable
        {
            code: `// eslint-disable-next-line ${RULE}\nconst a = b`,
            options: [{ rules: ['no-console'] }],
        },
    ],
    invalid: [
        { code: `// eslint-disable-next-line ${RULE}\nconst a = b`, errors: error },
        { code: `const a = b // eslint-disable-line ${RULE}`, errors: error },
        { code: `/* eslint-disable ${RULE} */\nconst a = b`, errors: error },
        { code: `// eslint-disable-next-line no-console, ${RULE}\nconst a = b`, errors: error },
        // a dash run with nothing after it is no reason
        { code: `// eslint-disable-next-line ${RULE} -- \nconst a = b`, errors: error },
        { code: `// eslint-disable-next-line ${RULE} --   \nconst a = b`, errors: error },
        // no rule list: every rule, this one included
        { code: '// eslint-disable-next-line\nconst a = b', errors: error },
        {
            code: '// eslint-disable-next-line no-console\nconsole.log(1)',
            options: [{ rules: ['no-console'] }],
            errors: error,
        },
    ],
})
