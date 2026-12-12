import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import assert from 'node:assert/strict'

import { Linter, RuleTester } from 'eslint'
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
        parserOptions: {
            project: './tsconfig.json',
            tsconfigRootDir: fixtures,
            // See no-floating-result.test.mjs.
            disallowAutomaticSingleRunInference: true,
        },
    },
})

// The brand is declared in the tested code itself: importing it from a fixture module made the
// TypeScript checker of the CI runner fail to resolve the import (errorNoModuleMemberSymbol), and
// then throw while printing that error. feat-333 found the cause (typescript-eslint's single-run
// inference on CI, now turned off below); the declarations stay, they keep the cases
// self-contained. A renamed import is the same symbol to the checker as an alias chain, which the
// cases below cover.
const header = [
    "declare const brandKey: ' brand'",
    'type Brand<T, Id> = T & { readonly [brandKey]: [T, Id] }',
    "type UserId = Brand<bigint, 'UserId'>",
    // More brands, for a predicate that swaps one brand for another.
    "type RawToken = Brand<string, 'RawToken'>",
    "type TokenHash = Brand<string, 'TokenHash'>",
    "type EntityId = Brand<string, 'EntityId'>",
    "type NormalizedEmail = Brand<string, 'NormalizedEmail'>",
    'type U = UserId',
    'type Row = { id: UserId; name: string }',
    'declare const x: bigint',
    'declare const row: unknown',
    'declare const loose: any',
    // A value of type `object` and a record of unknown values are opaque too.
    'declare const obj: object',
    'declare const bag: Dict<unknown>',
    'declare const strings: Dict<string>',
    // A value of a known type, cast to a type with a branded field: still allowed.
    'declare const dbRow: { id: UserId; name: string; extra: number }',
    'type Nested = { owner: { profile: { id: UserId } } }',
    'type Tree = { id: UserId; children: Tree[] }',
    'type Plain = { name: string; tags: string[]; self?: Plain }',
    // Containers declared here, not taken from the lib: the checker of the CI runner
    // does not load the default lib for this fixture (Array, Promise, Set, Map, Record resolve to
    // nothing there). A generic interface is the same type reference as Promise<X> or X[], an
    // index signature the same as Record<string, X>. (The cause was the single-run inference,
    // feat-333.)
    'interface Box<T> { value: T }',
    'interface Pair<A, B> { a: A; b: B }',
    'type Dict<T> = { [key: string]: T }',
    'export {}',
    '',
].join('\n')
// A constructor module and a test file, by path (CONSTRUCTOR_MODULES, TEST_FILES).
const constructorModule = `${fixtures}packages/shared/src/brand/index.ts`
const testFile = `${fixtures}packages/frontend/src/__tests__/guard.spec.ts`
// The backend's brands live in app/shared/domain; a feature brands through them.
const backendDomain = `${fixtures}packages/backend/src/app/shared/domain/ids.ts`
const featureFile = `${fixtures}packages/backend/src/app/features/probe/probe-service.ts`

const valid = (code, file = filename) => ({ code: header + code, filename: file })
const invalid = (code, messageId = 'brandCast', file = filename) => ({
    code: header + code,
    filename: file,
    errors: [{ messageId }],
})
// In RuleTester the rule is registered as `rule-to-test/no-brand-cast`; the configs name it
// `local/no-brand-cast`. The rule matches the directive by its rule name, not the plugin.
const disable = (reason) =>
    `// eslint-disable-next-line rule-to-test/no-brand-cast${reason === '' ? '' : ` -- ${reason}`}\n`

tester.run('no-brand-cast', rule, {
    valid: [
        valid('const a = [1, 2] as const'),
        valid('const b = x as bigint'),
        valid("const c = 'a' as string"),
        // A cast from a value of a known type looks at the cast type only (the header).
        valid('const d = dbRow as Row'),
        valid('const f = dbRow as { id: UserId }'),
        valid('const g = [dbRow] as [Row]'),
        // From unknown / any, a type without a brand anywhere stays allowed.
        valid('const i = row as Dict<string>'),
        valid('function j<T extends string>(v: unknown): T {\n    return v as T\n}'),
        valid('const l = row as Plain'),
        valid('const m = loose as { name: string }'),
        // A known value through `as unknown` is a type-system workaround, not unknown data: not a
        // brand cast, but kept only with a reason.
        valid(`${disable('the row comes from a typed query')}const n = dbRow as unknown as Row`),
        valid(`${disable('a workaround')}const o = (dbRow as unknown) as Row`),
        // The walk stops at MAX_FIELD_DEPTH (6): a brand in the seventh level of fields
        // is not looked for.
        valid('const p = row as { a: { b: { c: { d: { e: { f: { g: UserId } } } } } } }'),
        // A constructor module brands by a cast or a guard.
        valid('const q = x as UserId', constructorModule),
        valid('const r = row as Row', constructorModule),
        valid(
            'function isUserId(v: unknown): v is UserId {\n    return true\n}',
            constructorModule,
        ),
        valid('const isRow = (v: unknown): v is Row => v !== null', constructorModule),
        valid('const u = x as UserId', backendDomain),
        // A test file reports nothing: casts, guards and `as unknown as` build its fixtures.
        valid('const s = x as UserId', testFile),
        valid('const t = dbRow as unknown as Row', testFile),
        valid('function isUserId(v: unknown): v is UserId {\n    return true\n}', testFile),
        // A predicate to a type without a brand.
        valid('function isText(v: unknown): v is string {\n    return typeof v === "string"\n}'),
        valid('function isPlain(v: unknown): v is Plain {\n    return v !== null\n}'),
        valid('function isBox(v: unknown): v is Box<string> {\n    return v !== null\n}'),
        valid('function check(v: unknown): asserts v {\n    if (v === null) throw new Error()\n}'),
        // A predicate that narrows a value that already has the brand creates none.
        valid('const present = (v: UserId | null): v is UserId => v !== null'),
        valid(
            'function isRowValue(v: Row | string): v is Row {\n    return typeof v !== "string"\n}',
        ),
        valid(
            'function hasId(v: { id: UserId | null }): v is { id: UserId } {\n    return v.id !== null\n}',
        ),
        // The parameter carries every brand of the target type.
        valid(
            'function same(v: { id: EntityId; email: NormalizedEmail; n: number }): v is { id: EntityId; email: NormalizedEmail; n: 1 } {\n    return v.n === 1\n}',
        ),
        valid('const both = (v: RawToken | TokenHash): v is TokenHash => v.length > 0'),
        valid(
            'function narrowT<T extends UserId | null>(v: T): v is T & UserId {\n    return v !== null\n}',
        ),
        // A plain cast with no `unknown` step, and a single cast to unknown.
        valid('const u = dbRow as { id: UserId; name: string }'),
        valid('const v = dbRow as unknown'),
        // From `object` or a record of unknown values, a type without a brand.
        valid('const w = obj as Plain'),
        valid('const x0 = bag as { name: string }'),
        // A record of known values is not opaque: only the cast type is looked at.
        valid('const x3 = strings as { id: UserId }'),
    ],
    invalid: [
        invalid('const v = x as UserId', 'brandCast', featureFile),
        invalid('const a = x as UserId'),
        invalid('const b = x as U'),
        invalid('type Alias = U\nconst c = x as Alias'),
        invalid('const d = (x as unknown) as UserId'),
        invalid('const e = <UserId>x'),
        invalid('const f = x as UserId | null'),
        // Containers of a brand and a type parameter constrained to one.
        invalid('const g = row as [UserId]'),
        invalid('const h = row as Box<UserId>'),
        invalid('const i = row as Pair<string, UserId | null>'),
        invalid('const j = row as Dict<UserId>'),
        invalid('const k = row as Box<Dict<UserId>>'),
        invalid('function m<T extends UserId | null>(v: unknown): T {\n    return v as T\n}'),
        // A cast from unknown or any to a type with a brand in a field, at any depth:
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
        // A type first met deep (its fields cut by the depth limit) is still walked
        // when it comes again near the top.
        // The deepest level looked into, MAX_FIELD_DEPTH (6).
        invalid('const x1 = row as { a: { b: { c: { d: { e: { f: UserId } } } } } }'),
        invalid(
            'type Rec = { inner: { id: UserId } }\n' +
                'type Deep = { a: { b: { c: { d: { x: Rec } } } }; y: Rec }\n' +
                'const x2 = row as Deep',
        ),
        // A cast from `object` or a record of unknown values to a type with a branded
        // field.
        invalid('const z1 = obj as Row'),
        invalid('const z2 = bag as { id: UserId }'),
        invalid('const z3 = bag as Nested'),
        // A type predicate that brands, outside a constructor module.
        invalid(
            'function isUserId(v: unknown): v is UserId {\n    return typeof v === "bigint"\n}',
            'brandPredicate',
        ),
        invalid('const isU = (v: unknown): v is U => true', 'brandPredicate'),
        invalid(
            'const isUserId = function (v: bigint): v is UserId {\n    return v > 0n\n}',
            'brandPredicate',
        ),
        invalid('function assertUserId(v: unknown): asserts v is UserId {}', 'brandPredicate'),
        invalid(
            'class Guards {\n    isUserId(v: bigint): v is UserId {\n        return true\n    }\n}',
            'brandPredicate',
        ),
        invalid('interface Guard {\n    check(v: unknown): v is UserId\n}', 'brandPredicate'),
        invalid('type Check = (v: unknown) => v is UserId | null', 'brandPredicate'),
        // A brand in a field of the predicate type, from a value without one.
        invalid(
            'function isRow(v: unknown): v is Row {\n    return v !== null\n}',
            'brandPredicate',
        ),
        invalid(
            'function isNested(v: Plain): v is Plain & Nested {\n    return true\n}',
            'brandPredicate',
        ),
        invalid(
            'function isRows(v: unknown): v is Box<Row> {\n    return true\n}',
            'brandPredicate',
        ),
        // A brand the parameter lacks, though it has another one (a brand swap).
        invalid(
            'function isHash(v: RawToken): v is TokenHash {\n    return v.length === 64\n}',
            'brandPredicate',
        ),
        invalid(
            'function hasEmail(v: { id: EntityId; email: string }): v is { id: EntityId; email: NormalizedEmail } {\n    return true\n}',
            'brandPredicate',
        ),
        invalid(
            'const toUser = (v: UserId | RawToken): v is UserId | TokenHash => true',
            'brandPredicate',
        ),
        // `as unknown as` needs a reason, in any module but a test.
        invalid('const y1 = dbRow as unknown as Row', 'unknownDoubleCast'),
        invalid('const y2 = x as unknown as string', 'unknownDoubleCast'),
        invalid('const y3 = <Plain>(<unknown>x)', 'unknownDoubleCast'),
        invalid('const y4 = dbRow as unknown as Row', 'unknownDoubleCast', constructorModule),
        // A brand cast through `unknown` is one report: the brand cast.
        invalid('const y5 = x as unknown as UserId'),
        // The directive without a reason hides the cast and is reported itself.
        invalid(`${disable('')}const y6 = dbRow as unknown as Row`, 'missingReason'),
    ],
})

// A directive that ends in a bare `--` has no reason. ESLint itself also reports that
// directive (it reads `no-brand-cast --` as an unknown rule name), which RuleTester does not
// accept next to the rule's own report, so the rule's messages are filtered out of a Linter run.
test('a bare trailing -- is reported as missingReason', () => {
    const linter = new Linter({ configType: 'flat' })
    const messages = linter.verify(
        `${header}// eslint-disable-next-line local/no-brand-cast --\nconst y7 = x\n`,
        {
            files: ['**/*.ts'],
            plugins: { local: { rules: { 'no-brand-cast': rule } } },
            languageOptions: {
                parser: tseslint.parser,
                parserOptions: {
                    project: './tsconfig.json',
                    tsconfigRootDir: fixtures,
                    // See no-floating-result.test.mjs.
                    disallowAutomaticSingleRunInference: true,
                },
            },
            rules: { 'local/no-brand-cast': 'error' },
        },
        filename,
    )
    const own = messages.filter((message) => message.ruleId === 'local/no-brand-cast')
    assert.deepEqual(
        own.map((message) => message.messageId),
        ['missingReason'],
    )
})
