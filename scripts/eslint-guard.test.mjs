// docs/quality/code-quality-gaps.md, "P1. Захист TypeScript і ESLint": the key ESLint rules stay
// at `error` in every layer. The config ESLint resolves for one representative file per layer
// (the nearest eslint.config.ts, as `eslint .` uses it) is read through the Node API; a layer that
// legitimately relaxes a key rule lists it under `relaxed` with the reason. A relaxed rule that is
// back at `error` fails too, so the lists only shrink.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ESLint } from 'eslint'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const UNSAFE_RULES = [
    '@typescript-eslint/no-unsafe-argument',
    '@typescript-eslint/no-unsafe-assignment',
    '@typescript-eslint/no-unsafe-call',
    '@typescript-eslint/no-unsafe-member-access',
    '@typescript-eslint/no-unsafe-return',
]

// docs/quality/code-quality-gaps.md, "P1. Небезпечні приведення типів": a narrowing `as` is an
// error; the files that had reports when it was enabled are counted in eslint-suppressions.json.
const UNSAFE_ASSERTION = '@typescript-eslint/no-unsafe-type-assertion'

/** Required at `error` in every layer unless the layer lists it under `relaxed`. */
const KEY_RULES = [
    '@typescript-eslint/no-explicit-any',
    ...UNSAFE_RULES,
    '@typescript-eslint/strict-boolean-expressions',
    '@typescript-eslint/switch-exhaustiveness-check',
    // ADR 0007: a branded type comes from its constructor or a schema, not from a cast.
    'local/no-brand-cast',
    // `JSON.parse(raw) as T`: external JSON is parsed into unknown and narrowed.
    'json-boundary/no-parse-cast',
    UNSAFE_ASSERTION,
    // A disable of UNSAFE_ASSERTION carries a reason after ` -- ` (scripts/eslint-rules).
    'local/disable-reason',
]

const TESTS_MAY_CAST = 'tests may cast (ADR 0007; the rule skips test files too)'
const TESTS_PARSE_FIXTURES = 'tests parse their own fixtures'
const TESTS_UNSAFE =
    'tests drive mocks and partial fakes; the root config turns the family off for *.spec.ts / *.test.ts'
// @vue/eslint-config-typescript (allowComponentTypeUnsafety, on by default) turns the five off for
// .ts and .vue: typescript-eslint reads a .vue component without its type. With it off the
// frontend has 196 reports in 50 files (measured 2026-12-20); landing has it off already.
const FRONTEND_VUE_UNSAFE =
    'frontend: allowComponentTypeUnsafety of @vue/eslint-config-typescript; 196 reports in 50 files with it off, a follow-up turns them on'
const FRONTEND_STRICT_BOOLEAN =
    'frontend: never enabled; 168 reports in 51 files with the root options (measured 2026-12-20), a follow-up turns it on'
const JS_UNTYPED =
    'plain JS: disableTypeChecked (no tsconfig covers the file), so type-aware rules do not run'
const JS_NO_CASTS = 'plain JS has no type casts'
const TESTS_NARROW_FIXTURES =
    'tests narrow the fixtures and partial fakes they have just built (`as never`, mocks of uWS, drizzle, ioredis)'
const BRAND_CONSTRUCTOR =
    'ADR 0007 constructor module: making a branded value is an `as Brand`, checked by its guards and tests'

const relaxAll = (rules, reason) => Object.fromEntries(rules.map((rule) => [rule, reason]))

/**
 * One representative file per layer. Landing comes before frontend on purpose: both call
 * configureVueProject of the same @vue/eslint-config-typescript instance, which keeps the options
 * in module state, so a key landing sets and frontend leaves out would leak into frontend when one
 * process loads landing first (an editor, `eslint packages/landing packages/frontend`). Resolving
 * landing first here makes such a leak show as a stale frontend relaxation. `extra`: rules required at `error` in that layer on top of
 * KEY_RULES; `relaxed`: key rules that are not `error` there, each with its reason.
 */
const LAYERS = [
    {
        layer: 'backend vendor',
        file: 'packages/backend/src/vendor/routing/assemble-route.ts',
        extra: ['local/no-floating-result'],
        relaxed: {},
    },
    {
        layer: 'backend app',
        file: 'packages/backend/src/app/http/csrf-guard.ts',
        extra: ['local/no-floating-result'],
        relaxed: {},
    },
    {
        layer: 'backend spec',
        file: 'packages/backend/src/app/http/csrf-guard.spec.ts',
        extra: ['vitest/no-focused-tests'],
        relaxed: {
            '@typescript-eslint/no-explicit-any':
                'partial fakes of uWS, drizzle and ioredis objects',
            ...relaxAll(UNSAFE_RULES, TESTS_UNSAFE),
            'local/no-brand-cast': TESTS_MAY_CAST,
            'json-boundary/no-parse-cast': TESTS_PARSE_FIXTURES,
            [UNSAFE_ASSERTION]: TESTS_NARROW_FIXTURES,
        },
    },
    {
        layer: 'backend test-support',
        file: 'packages/backend/src/test-support/describe-if.ts',
        extra: [],
        relaxed: {
            '@typescript-eslint/no-explicit-any':
                'partial fakes of uWS, drizzle and ioredis objects',
            'local/no-brand-cast': TESTS_MAY_CAST,
            'json-boundary/no-parse-cast': TESTS_PARSE_FIXTURES,
            [UNSAFE_ASSERTION]: TESTS_NARROW_FIXTURES,
        },
    },
    {
        layer: 'backend brand constructors',
        file: 'packages/backend/src/app/shared/domain/secrets.ts',
        extra: ['local/no-floating-result'],
        relaxed: { [UNSAFE_ASSERTION]: BRAND_CONSTRUCTOR },
    },
    {
        layer: 'shared brand constructors',
        file: 'packages/shared/src/brand/index.ts',
        extra: [],
        relaxed: { [UNSAFE_ASSERTION]: BRAND_CONSTRUCTOR },
    },
    {
        layer: 'shared',
        file: 'packages/shared/src/enums/languages.ts',
        extra: [],
        relaxed: {},
    },
    {
        layer: 'documentation (root TS)',
        file: 'documentation/.vitepress/sidebar.ts',
        extra: [],
        relaxed: {
            'local/no-brand-cast': 'brands live in backend and shared; the rule is scoped to them',
        },
    },
    {
        layer: 'landing .ts',
        file: 'packages/landing/build/urls.ts',
        extra: [],
        relaxed: {},
    },
    {
        layer: 'landing .vue',
        file: 'packages/landing/src/App.vue',
        extra: [],
        relaxed: {},
    },
    {
        layer: 'landing test',
        file: 'packages/landing/src/__tests__/render.spec.ts',
        extra: ['vitest/no-focused-tests'],
        relaxed: {
            'local/no-brand-cast': TESTS_MAY_CAST,
            'json-boundary/no-parse-cast': TESTS_PARSE_FIXTURES,
            [UNSAFE_ASSERTION]: TESTS_NARROW_FIXTURES,
        },
    },
    {
        layer: 'frontend .ts',
        file: 'packages/frontend/src/utils/base-api.ts',
        extra: [],
        relaxed: {
            ...relaxAll(UNSAFE_RULES, FRONTEND_VUE_UNSAFE),
            '@typescript-eslint/strict-boolean-expressions': FRONTEND_STRICT_BOOLEAN,
        },
    },
    {
        layer: 'frontend .vue',
        file: 'packages/frontend/src/App.vue',
        extra: ['vue/no-restricted-syntax'],
        relaxed: {
            ...relaxAll(UNSAFE_RULES, FRONTEND_VUE_UNSAFE),
            '@typescript-eslint/strict-boolean-expressions': FRONTEND_STRICT_BOOLEAN,
        },
    },
    {
        layer: 'frontend unit test',
        file: 'packages/frontend/src/utils/__tests__/sentry-service.spec.ts',
        extra: [],
        relaxed: {
            ...relaxAll(UNSAFE_RULES, FRONTEND_VUE_UNSAFE),
            '@typescript-eslint/strict-boolean-expressions': FRONTEND_STRICT_BOOLEAN,
            'local/no-brand-cast': TESTS_MAY_CAST,
            'json-boundary/no-parse-cast': TESTS_PARSE_FIXTURES,
            [UNSAFE_ASSERTION]: TESTS_NARROW_FIXTURES,
        },
    },
    {
        layer: 'frontend e2e',
        file: 'packages/frontend/e2e/mock/admin-tables.spec.ts',
        extra: [],
        relaxed: {
            ...relaxAll(UNSAFE_RULES, FRONTEND_VUE_UNSAFE),
            '@typescript-eslint/strict-boolean-expressions': FRONTEND_STRICT_BOOLEAN,
            'local/no-brand-cast': TESTS_MAY_CAST,
            'json-boundary/no-parse-cast': TESTS_PARSE_FIXTURES,
            [UNSAFE_ASSERTION]: TESTS_NARROW_FIXTURES,
        },
    },
    {
        layer: 'scripts (plain JS)',
        file: 'scripts/check-fast.mjs',
        extra: [],
        relaxed: {
            ...relaxAll(UNSAFE_RULES, JS_UNTYPED),
            '@typescript-eslint/strict-boolean-expressions': JS_UNTYPED,
            '@typescript-eslint/switch-exhaustiveness-check': JS_UNTYPED,
            'local/no-brand-cast': JS_NO_CASTS,
            'json-boundary/no-parse-cast': JS_NO_CASTS,
            [UNSAFE_ASSERTION]: JS_NO_CASTS,
            'local/disable-reason': JS_NO_CASTS,
        },
    },
]

const SEVERITY_NAMES = ['off', 'warn', 'error']

/** `off`, `warn`, `error` or `absent` for a rule entry of a resolved config. */
function severityOf(entry) {
    if (entry === undefined) return 'absent'
    const level = Array.isArray(entry) ? entry[0] : entry
    return typeof level === 'number' ? (SEVERITY_NAMES[level] ?? String(level)) : String(level)
}

/** The problems of one layer, given the rules and linterOptions ESLint resolved for its file. */
function checkLayer({ layer, file, extra, relaxed }, config) {
    const where = `${layer} (${file})`
    const problems = []
    const rules = config.rules ?? {}
    for (const rule of [...KEY_RULES, ...extra]) {
        const severity = severityOf(rules[rule])
        if (Object.hasOwn(relaxed, rule)) {
            if (severity === 'error') {
                problems.push(
                    `${where}: ${rule} is error, but the layer still lists it as relaxed: remove the stale entry from scripts/eslint-guard.test.mjs`,
                )
            }
        } else if (severity !== 'error') {
            problems.push(
                `${where}: ${rule} is ${severity}, expected error (key rule; fix the code, do not weaken the rule)`,
            )
        }
    }
    const directives = severityOf(config.linterOptions?.reportUnusedDisableDirectives)
    if (directives !== 'error') {
        problems.push(
            `${where}: linterOptions.reportUnusedDisableDirectives is ${directives}, expected error`,
        )
    }
    return problems
}

test('every layer names an existing file and only key rules as relaxed, with a reason', () => {
    for (const { layer, file, relaxed } of LAYERS) {
        assert.ok(
            existsSync(join(ROOT, file)),
            `${layer}: ${file} does not exist; pick another file`,
        )
        for (const [rule, reason] of Object.entries(relaxed)) {
            assert.ok(KEY_RULES.includes(rule), `${layer}: ${rule} is not a key rule`)
            assert.ok(reason.trim().length > 20, `${layer}: ${rule} has no reason`)
        }
    }
})

test('the key ESLint rules are error in every layer', async () => {
    const eslint = new ESLint({ cwd: ROOT })
    const problems = []
    for (const entry of LAYERS) {
        const config = await eslint.calculateConfigForFile(join(ROOT, entry.file))
        assert.ok(config, `${entry.layer}: ${entry.file} is ignored by ESLint`)
        problems.push(...checkLayer(entry, config))
    }
    assert.deepEqual(problems, [], `\n${problems.join('\n')}`)
})

test('checkLayer names a weakened rule, a stale relaxation and the disable directives', () => {
    const layer = { layer: 'x', file: 'a.ts', extra: [], relaxed: {} }
    const allError = Object.fromEntries(KEY_RULES.map((rule) => [rule, [2]]))
    const linterOptions = { reportUnusedDisableDirectives: 2 }
    assert.deepEqual(checkLayer(layer, { rules: allError, linterOptions }), [])

    const weakened = { ...allError, '@typescript-eslint/no-explicit-any': [1] }
    assert.deepEqual(checkLayer(layer, { rules: weakened, linterOptions }), [
        'x (a.ts): @typescript-eslint/no-explicit-any is warn, expected error (key rule; fix the code, do not weaken the rule)',
    ])

    const { 'local/no-brand-cast': _dropped, ...withoutBrand } = allError
    assert.match(
        checkLayer(layer, { rules: withoutBrand, linterOptions }).join('\n'),
        /local\/no-brand-cast is absent, expected error/,
    )

    const relaxedLayer = {
        ...layer,
        relaxed: { 'local/no-brand-cast': 'a reason long enough here' },
    }
    assert.match(
        checkLayer(relaxedLayer, { rules: allError, linterOptions }).join('\n'),
        /local\/no-brand-cast is error, but the layer still lists it as relaxed/,
    )

    assert.match(
        checkLayer(layer, { rules: allError, linterOptions: {} }).join('\n'),
        /reportUnusedDisableDirectives is absent, expected error/,
    )
})

// eslint-suppressions.json is ESLint's own suppressions file, read by every `eslint` run from the
// repository root (`pnpm lint`, check-fast). It counts per file the reports of UNSAFE_ASSERTION
// that predate the rule. ESLint itself fails on a report in a file not listed, on a count that
// grew, and on a count that dropped in a file it lints ("There are suppressions left that do not
// occur anymore", fixed with `--prune-suppressions`). It does not see an entry whose file is gone
// or no longer linted, and it would accept any rule: those are checked here, so the file holds
// nothing but the debt of this one rule and only shrinks.
const SUPPRESSIONS_FILE = 'eslint-suppressions.json'
const SUPPRESSIBLE_RULES = [UNSAFE_ASSERTION]

/** The problems of a suppressions object, given how to tell a missing and an ignored file. */
function suppressionProblems(suppressions, { exists, ignored }) {
    const problems = []
    for (const [file, rules] of Object.entries(suppressions)) {
        if (!exists(file)) {
            problems.push(`${file}: no such file; remove its entry from ${SUPPRESSIONS_FILE}`)
        } else if (ignored(file)) {
            problems.push(`${file}: ESLint ignores it; remove its entry from ${SUPPRESSIONS_FILE}`)
        }
        for (const [rule, entry] of Object.entries(rules)) {
            if (!SUPPRESSIBLE_RULES.includes(rule)) {
                problems.push(
                    `${file}: ${rule} is suppressed; only ${SUPPRESSIBLE_RULES.join(', ')} has a ratchet (fix the code, do not suppress a rule)`,
                )
            }
            if (!Number.isInteger(entry?.count) || entry.count < 1) {
                problems.push(`${file}: ${rule} has count ${String(entry?.count)}, expected >= 1`)
            }
        }
    }
    return problems
}

test('eslint-suppressions.json counts only the unsafe assertions of files ESLint lints', async () => {
    const suppressions = JSON.parse(readFileSync(join(ROOT, SUPPRESSIONS_FILE), 'utf8'))
    const eslint = new ESLint({ cwd: ROOT })
    const ignoredFiles = new Set()
    for (const file of Object.keys(suppressions)) {
        if (existsSync(join(ROOT, file)) && (await eslint.isPathIgnored(join(ROOT, file)))) {
            ignoredFiles.add(file)
        }
    }
    const problems = suppressionProblems(suppressions, {
        exists: (file) => existsSync(join(ROOT, file)),
        ignored: (file) => ignoredFiles.has(file),
    })
    assert.deepEqual(problems, [], `\n${problems.join('\n')}`)
})

test('suppressionProblems names a missing file, an ignored file, a foreign rule and a bad count', () => {
    const entry = (count) => ({ [UNSAFE_ASSERTION]: { count } })
    const exists = (file) => file !== 'gone.ts'
    const ignored = (file) => file === 'dist/x.ts'
    assert.deepEqual(suppressionProblems({ 'a.ts': entry(2) }, { exists, ignored }), [])
    assert.deepEqual(
        suppressionProblems(
            {
                'gone.ts': entry(1),
                'dist/x.ts': entry(1),
                'b.ts': { '@typescript-eslint/no-explicit-any': { count: 1 } },
                'c.ts': entry(0),
            },
            { exists, ignored },
        ),
        [
            `gone.ts: no such file; remove its entry from ${SUPPRESSIONS_FILE}`,
            `dist/x.ts: ESLint ignores it; remove its entry from ${SUPPRESSIONS_FILE}`,
            `b.ts: @typescript-eslint/no-explicit-any is suppressed; only ${UNSAFE_ASSERTION} has a ratchet (fix the code, do not suppress a rule)`,
            `c.ts: ${UNSAFE_ASSERTION} has count 0, expected >= 1`,
        ],
    )
})
