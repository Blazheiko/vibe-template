import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { RuleTester } from 'eslint'
import tseslint from 'typescript-eslint'

import rule from './no-brand-cast.mjs'

// A failure inside the TypeScript checker has a deep stack; keep all of it in the report.
Error.stackTraceLimit = Infinity

const fixtures = fileURLToPath(new URL('./fixtures/', import.meta.url))
const filename = `${fixtures}file.ts`

RuleTester.it = test
RuleTester.describe = (_name, fn) => fn()

const tester = new RuleTester({
    languageOptions: {
        parser: tseslint.parser,
        parserOptions: { project: './tsconfig.json', tsconfigRootDir: fixtures },
    },
})

// The brand is declared in the tested code itself: importing it from a fixture module made the
// TypeScript checker of the CI runner fail to resolve the import (errorNoModuleMemberSymbol), and
// then throw while printing that error. A renamed import is the same symbol to the checker as an
// alias chain, which the cases below cover.
const header = [
    "declare const brandKey: ' brand'",
    'type Brand<T, Id> = T & { readonly [brandKey]: [T, Id] }',
    "type UserId = Brand<bigint, 'UserId'>",
    'type U = UserId',
    'type Row = { id: UserId; name: string }',
    'declare const x: bigint',
    'declare const row: unknown',
    'declare const loose: any',
    // feat-315: a value of a known type, cast to a type with a branded field: still allowed.
    'declare const dbRow: { id: UserId; name: string; extra: number }',
    'type Nested = { owner: { profile: { id: UserId } } }',
    'type Tree = { id: UserId; children: Tree[] }',
    'type Plain = { name: string; tags: string[]; self?: Plain }',
    // feat-271: containers declared here, not taken from the lib: the checker of the CI runner
    // does not load the default lib for this fixture (Array, Promise, Set, Map, Record resolve to
    // nothing there). A generic interface is the same type reference as Promise<X> or X[], an
    // index signature the same as Record<string, X>.
    'interface Box<T> { value: T }',
    'interface Pair<A, B> { a: A; b: B }',
    'type Dict<T> = { [key: string]: T }',
    'export {}',
    '',
].join('\n')
const valid = (code) => ({ code: header + code, filename })
const invalid = (code) => ({ code: header + code, filename, errors: [{ messageId: 'brandCast' }] })

tester.run('no-brand-cast', rule, {
    valid: [
        valid('const a = [1, 2] as const'),
        valid('const b = x as bigint'),
        valid("const c = 'a' as string"),
        // A cast from a value of a known type looks at the cast type only (the header).
        valid('const d = dbRow as Row'),
        valid('const f = dbRow as { id: UserId }'),
        valid('const g = [dbRow] as [Row]'),
        // feat-315: from unknown / any, a type without a brand anywhere stays allowed.
        valid('const i = row as Dict<string>'),
        valid('function j<T extends string>(v: unknown): T {\n    return v as T\n}'),
        valid('const l = row as Plain'),
        valid('const m = loose as { name: string }'),
        // A known value through `as unknown` is a type-system workaround, not unknown data.
        valid('const n = dbRow as unknown as Row'),
        valid('const o = (dbRow as unknown) as Row'),
        // feat-320: the walk stops at MAX_FIELD_DEPTH (6): a brand in the seventh level of fields
        // is not looked for.
        valid('const p = row as { a: { b: { c: { d: { e: { f: { g: UserId } } } } } } }'),
    ],
    invalid: [
        invalid('const a = x as UserId'),
        invalid('const b = x as U'),
        invalid('type Alias = U\nconst c = x as Alias'),
        invalid('const d = (x as unknown) as UserId'),
        invalid('const e = <UserId>x'),
        invalid('const f = x as UserId | null'),
        // feat-271: containers of a brand and a type parameter constrained to one.
        invalid('const g = row as [UserId]'),
        invalid('const h = row as Box<UserId>'),
        invalid('const i = row as Pair<string, UserId | null>'),
        invalid('const j = row as Dict<UserId>'),
        invalid('const k = row as Box<Dict<UserId>>'),
        invalid('function m<T extends UserId | null>(v: unknown): T {\n    return v as T\n}'),
        // feat-315: a cast from unknown or any to a type with a brand in a field, at any depth:
        // a parsed record (JSON.parse) gets its brands through a check, not through `as`.
        invalid('const n = row as Row'),
        invalid('const o = row as unknown as Row'),
        invalid('const p = loose as Row'),
        invalid('const p2 = loose as unknown as Row'),
        invalid('const p3 = (row as object) as Row'),
        invalid('const q = row as { id: UserId }'),
        invalid('const r = row as [Row]'),
        invalid('const s = row as Box<Row>'),
        invalid('const t = row as Nested'),
        invalid('const u = row as Tree'),
        invalid('const v = row as { owner?: { id: UserId | null } }'),
        invalid('function w<T extends Row>(v: unknown): T {\n    return v as T\n}'),
        // feat-318: a type first met deep (its fields cut by the depth limit) is still walked
        // when it comes again near the top.
        // feat-320: the deepest level looked into, MAX_FIELD_DEPTH (6).
        invalid('const x1 = row as { a: { b: { c: { d: { e: { f: UserId } } } } } }'),
        invalid(
            'type Rec = { inner: { id: UserId } }\n' +
                'type Deep = { a: { b: { c: { d: { x: Rec } } } }; y: Rec }\n' +
                'const x2 = row as Deep',
        ),
    ],
})
