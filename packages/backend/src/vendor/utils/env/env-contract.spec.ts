import { describe, expect, it } from 'vitest'
import { createEnvReader } from './env-reader.js'
import { parseBoolean } from './parse-boolean.js'
import { parseInteger } from './read-int.js'
import { checkEnvGroup, declareEnv, declaredEnv, envDeclarationConflicts } from './env-semantics.js'

// feat-082 (N): the one reading of booleans and integers, as documented in
// documentation/backend/configuration.md.

describe('parseBoolean', () => {
    it.each([
        ['true', true],
        ['TRUE', true],
        ['True', true],
        ['1', true],
        ['yes', true],
        ['YES', true],
        ['on', true],
        [' On ', true],
        ['false', false],
        ['FALSE', false],
        ['0', false],
        ['no', false],
        ['off', false],
        [' OFF\n', false],
    ])('%j -> %s', (raw, expected) => {
        expect(parseBoolean('FLAG', raw, !expected)).toEqual({ value: expected, error: null })
    })

    it.each([undefined, '', '   '])('%j is the default, whichever it is', (raw) => {
        expect(parseBoolean('FLAG', raw, true)).toEqual({ value: true, error: null })
        expect(parseBoolean('FLAG', raw, false)).toEqual({ value: false, error: null })
    })

    it.each(['2', 'y', 'n', 't', 'enabled', 'disable', 'truee', '-1', '1.0', 'null', 'tru e'])(
        '%j is an error naming the variable, with the default as the value',
        (raw) => {
            const result = parseBoolean('MY_FLAG', raw, true)
            expect(result.value).toBe(true)
            expect(result.error).toBe(
                `MY_FLAG must be one of true, 1, yes, on, false, 0, no, off, got "${raw}"`,
            )
        },
    )
})

describe('parseInteger', () => {
    const atLeast1 = { min: 1 }

    it.each([
        ['5', 5],
        ['  42  ', 42],
        ['007', 7],
        ['9007199254740991', 9_007_199_254_740_991],
    ])('%j -> %d', (raw, expected) => {
        expect(parseInteger('N', raw, 3, atLeast1)).toEqual({ value: expected, error: null })
    })

    it.each([undefined, '', '  '])('%j is the fallback', (raw) => {
        expect(parseInteger('N', raw, 3, atLeast1)).toEqual({ value: 3, error: null })
    })

    it.each(['1e3', '0x10', '-5', '+5', '1.5', '5.0', '1_000', 'abc', '5 5', 'Infinity', 'NaN'])(
        '%j is not a decimal integer',
        (raw) => {
            expect(parseInteger('N', raw, 3, atLeast1)).toEqual({
                value: 3,
                error: `N must be an integer >= 1, got "${raw}"`,
            })
        },
    )

    it('does not take a number beyond the safe integers', () => {
        expect(parseInteger('N', '9007199254740993', 3, atLeast1).error).toContain('got')
    })

    it('holds the bounds, both ends included', () => {
        const range = { min: 50, max: 30_000 }
        expect(parseInteger('N', '50', 1000, range).value).toBe(50)
        expect(parseInteger('N', '30000', 1000, range).value).toBe(30_000)
        expect(parseInteger('N', '49', 1000, range)).toEqual({
            value: 1000,
            error: 'N must be an integer from 50 to 30000, got "49"',
        })
        expect(parseInteger('N', '30001', 1000, range).error).not.toBeNull()
    })

    it('allows 0 where the minimum is 0, and says so', () => {
        expect(parseInteger('N', '0', 5, { min: 0 })).toEqual({ value: 0, error: null })
        expect(parseInteger('N', '0', 5, atLeast1).error).toBe('N must be an integer >= 1, got "0"')
    })
})

describe('createEnvReader', () => {
    const spec = {
        A: 'default',
        B: 'default',
        C: 'default',
        D: 'default',
        MISSING: 'default',
    } as const

    it('reads from the environment it is given and reports every problem at once', () => {
        const reader = createEnvReader({ A: 'yes', B: '1e3', C: 'maybe', D: '12' }, spec)
        expect(reader.bool('A', false)).toBe(true)
        expect(reader.int('B', 7, { min: 1 })).toBe(7)
        expect(reader.bool('C', true)).toBe(true)
        expect(reader.int('D', 7, { min: 1 })).toBe(12)
        expect(reader.int('MISSING', 9, { min: 1 })).toBe(9)
        expect(reader.error).toBe(
            'B must be an integer >= 1, got "1e3"; ' +
                'C must be one of true, 1, yes, on, false, 0, no, off, got "maybe"',
        )
    })

    it('has no error when all is well', () => {
        const reader = createEnvReader({ A: 'off' }, spec)
        reader.bool('A', true)
        expect(reader.error).toBeNull()
    })

    it('refuses to read a variable without a declared semantics', () => {
        const reader = createEnvReader({ X: '1' }, spec)
        expect(() => reader.int('X', 1, { min: 0 })).toThrow(
            'X is read without a declared empty-value semantics',
        )
        expect(() => reader.optional('X')).toThrow(/X is read without/)
    })

    it('declares its spec for the template coverage test', () => {
        createEnvReader({}, { DECLARED_BY_READER: 'disable' })
        expect(declaredEnv().get('DECLARED_BY_READER')).toBe('disable')
    })
})

// The three meanings of `NAME=` (env-semantics.ts), and an absent NAME for comparison.
describe('empty-value semantics', () => {
    const spec = { PORT: 'error', LIMIT: 'default', KEY: 'disable', FLAG: 'default' } as const

    it('default: an empty value is the code default, without an error', () => {
        const reader = createEnvReader({ LIMIT: '', FLAG: '  ' }, spec)
        expect(reader.int('LIMIT', 20, { min: 1 })).toBe(20)
        expect(reader.bool('FLAG', true)).toBe(true)
        expect(reader.error).toBeNull()
    })

    it('disable: an empty value is the feature off, without an error', () => {
        const reader = createEnvReader({ KEY: '' }, spec)
        expect(reader.optional('KEY')).toBeUndefined()
        expect(reader.string('KEY', '')).toBe('')
        expect(reader.error).toBeNull()
    })

    it('error: an empty value is a config error naming the variable and the expected form', () => {
        const reader = createEnvReader({ PORT: '' }, spec)
        expect(reader.int('PORT', 3000, { min: 1, max: 65535 })).toBe(3000)
        expect(reader.error).toBe(
            'PORT is empty: set an integer from 1 to 65535 or remove the line to use the default 3000',
        )
    })

    it('error: an absent variable still takes the default', () => {
        const reader = createEnvReader({}, spec)
        expect(reader.int('PORT', 3000, { min: 1, max: 65535 })).toBe(3000)
        expect(reader.error).toBeNull()
    })

    it('error applies to strings and booleans too', () => {
        const reader = createEnvReader(
            { HOST: ' ', SWITCH: '', NAME: '' },
            { HOST: 'error', SWITCH: 'error', NAME: 'error' },
        )
        expect(reader.string('HOST', '0.0.0.0', 'the address to listen on')).toBe('0.0.0.0')
        expect(reader.bool('SWITCH', false)).toBe(false)
        expect(reader.optional('NAME', 'a name')).toBeUndefined()
        expect(reader.error).toBe(
            'HOST is empty: set the address to listen on or remove the line to use the default 0.0.0.0; ' +
                'SWITCH is empty: set true or false or remove the line to use the default false; ' +
                'NAME is empty: set a name',
        )
    })

    it('an invalid value is an error whatever the semantics', () => {
        const reader = createEnvReader({ LIMIT: 'ten' }, spec)
        expect(reader.int('LIMIT', 20, { min: 1 })).toBe(20)
        expect(reader.error).toBe('LIMIT must be an integer >= 1, got "ten"')
    })

    it('keeps a problem the module reports itself', () => {
        const reader = createEnvReader({}, spec)
        reader.report(null)
        reader.report('MODE must be a or b, got "c"')
        expect(reader.error).toBe('MODE must be a or b, got "c"')
    })
})

describe('groups', () => {
    const spec = {
        G_ID: 'disable',
        G_SECRET: 'disable',
        G_URL: 'disable',
        G_NAME: 'default',
    } as const
    const names = ['G_ID', 'G_SECRET', 'G_URL'] as const

    it('is off without an error when none is set', () => {
        const reader = createEnvReader({ G_ID: '', G_NAME: 'x' }, spec)
        expect(reader.group('G', names)).toBe(false)
        expect(reader.error).toBeNull()
    })

    it('is on when every one is set', () => {
        const reader = createEnvReader({ G_ID: 'a', G_SECRET: 'b', G_URL: 'c' }, spec)
        expect(reader.group('G', names)).toBe(true)
        expect(reader.error).toBeNull()
    })

    it('a partly filled group is off and an error listing what is missing', () => {
        const reader = createEnvReader({ G_ID: 'a', G_SECRET: ' ' }, spec)
        expect(reader.group('G', names)).toBe(false)
        expect(reader.error).toBe(
            'G is partly configured: G_ID is set, missing G_SECRET, G_URL (set them, or clear G_ID to turn G off)',
        )
    })

    it('takes only variables whose empty value disables', () => {
        const reader = createEnvReader({}, spec)
        expect(() => reader.group('G', ['G_ID', 'G_NAME'])).toThrow(/G_NAME is in the group G/)
    })

    it('checkEnvGroup lists several set variables', () => {
        expect(checkEnvGroup({ A: '1', B: '2' }, 'ABC', ['A', 'B', 'C']).error).toBe(
            'ABC is partly configured: A, B are set, missing C (set them, or clear A, B to turn ABC off)',
        )
    })
})

describe('declareEnv', () => {
    it('keeps a variable declared with two semantics as a conflict', () => {
        declareEnv({ TWICE: 'default' })
        declareEnv({ TWICE: 'default' })
        expect(envDeclarationConflicts()).not.toContain('TWICE: default and default')
        declareEnv({ TWICE: 'error' })
        expect(envDeclarationConflicts()).toContain('TWICE: default and error')
    })
})
