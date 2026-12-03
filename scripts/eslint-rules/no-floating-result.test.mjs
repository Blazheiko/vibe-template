import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { RuleTester } from 'eslint'
import tseslint from 'typescript-eslint'

import rule from './no-floating-result.mjs'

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
            // feat-333: on CI (CI=true) typescript-eslint infers a single run and builds the program
            // from the files on disk, not from the code RuleTester passes for fixtures/file.ts: the
            // fixture's import and lib then do not resolve and the checker throws. Rule tests turn
            // that inference off.
            disallowAutomaticSingleRunInference: true,
        },
    },
})

// better-result comes from the ambient module of fixtures/better-result.d.ts. AppResult is the
// alias of packages/backend (services/shared/errors.ts) and Renamed a second step of aliases: the
// rule finds the type by the declaration of Ok / Err, not by a name. Thenable stands in for
// Promise (written before feat-333 found the single-run cause of the CI failures; `await` takes
// any object with `then`).
const header = [
    "import { Ok, type Result } from 'better-result'",
    'type AppError = { _tag: string }',
    'type AppResult<T> = Result<T, AppError>',
    'type Renamed<T> = AppResult<T>',
    'interface Thenable<T> { then(onfulfilled: (value: T) => unknown): unknown }',
    'declare function make(): AppResult<number>',
    'declare function makeRenamed(): Renamed<string>',
    'declare function makeOk(): Ok<number, AppError>',
    'declare function makeAsync(): Thenable<AppResult<number>>',
    'declare function maybe(): AppResult<number> | undefined',
    'declare function plain(): number',
    'declare function plainAsync(): Thenable<number>',
    'declare function use(value: unknown): void',
    // A class named like the library one, declared here: not a better-result Result.
    'class LocalOk { readonly value = 1 }',
    'declare function makeLocal(): LocalOk',
    'declare let slot: AppResult<number>',
    '',
].join('\n')
const valid = (code) => ({ code: header + code, filename })
const invalid = (code) => ({
    code: header + code,
    filename,
    errors: [{ messageId: 'floatingResult' }],
})

tester.run('no-floating-result', rule, {
    valid: [
        valid('const a = make()'),
        valid('slot = make()'),
        valid('function b(): AppResult<number> {\n    return make()\n}'),
        valid('const c = make().match({ ok: (v) => v, err: () => 0 })'),
        valid('const d = make()\nif (d.isErr()) use(d.error)'),
        valid('use(make())'),
        valid(
            'async function e(): Promise<void> {\n    const r = await makeAsync()\n    use(r)\n}',
        ),
        valid('plain()'),
        valid('void plain()'),
        valid('async function f(): Promise<void> {\n    await plainAsync()\n}'),
        valid('makeLocal()'),
        valid('const g = (): AppResult<number> => make()'),
        // feat-331: an unconstrained type parameter is not a Result.
        valid('const h = <T>(fn: () => T): void => {\n    fn()\n}'),
        valid('const i = <T extends number>(fn: () => T): void => {\n    fn()\n}'),
    ],
    invalid: [
        invalid('make()'),
        invalid('makeRenamed()'),
        invalid('makeOk()'),
        invalid('void make()'),
        invalid('const a = (): void => void make()'),
        invalid('async function b(): Promise<void> {\n    await makeAsync()\n}'),
        invalid('async function c(): Promise<void> {\n    void makeAsync()\n}'),
        invalid('void makeAsync()'),
        // A union with a Result (an optional call, a missing branch) still drops the Result.
        invalid('maybe()'),
        invalid('declare const flag: boolean\nflag ? make() : plain()'),
        // feat-331: a type parameter constrained to a Result, and an intersection with one.
        invalid('const d = <R extends AppResult<void>>(fn: () => R): void => {\n    fn()\n}'),
        invalid('declare function tagged(): AppResult<number> & { tag: 1 }\ntagged()'),
        invalid(
            'const e = <R extends AppResult<void> | undefined>(fn: () => R): void => {\n    fn()\n}',
        ),
    ],
})
