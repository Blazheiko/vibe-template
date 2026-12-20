// docs/quality/code-quality-gaps.md, "P1. Захист TypeScript і ESLint": the key ESLint rules stay
// at `error` in every layer. The config ESLint resolves for one representative file per layer
// (the nearest eslint.config.ts, as `eslint .` uses it) is read through the Node API; a layer that
// legitimately relaxes a key rule lists it under `relaxed` with the reason. A relaxed rule that is
// back at `error` fails too, so the lists only shrink.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ESLint } from 'eslint'
import ts from 'typescript'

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
        file: 'packages/frontend/src/utils/__tests__/api-client.spec.ts',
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

/** The files of the optional modules: a project made without a module has none of them. */
function moduleFilePatterns() {
    const dir = join(ROOT, 'modules')
    if (!existsSync(dir)) return []
    return readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && existsSync(join(dir, entry.name, 'module.json')))
        .flatMap(
            (entry) => JSON.parse(readFileSync(join(dir, entry.name, 'module.json'), 'utf8')).files,
        )
}

test('every layer names an existing file and only key rules as relaxed, with a reason', () => {
    const modulePatterns = moduleFilePatterns()
    for (const { layer, file, relaxed } of LAYERS) {
        assert.ok(
            existsSync(join(ROOT, file)),
            `${layer}: ${file} does not exist; pick another file`,
        )
        assert.ok(
            !modulePatterns.some((path) =>
                path.endsWith('/') ? file.startsWith(path) : file === path,
            ),
            `${layer}: ${file} belongs to an optional module, which a project can leave out; pick a base file`,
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

// docs/quality/code-quality-gaps.md, "P1. Небезпечні приведення типів": a disable directive is a
// way out of every rule above, so each one names its rules and says why after ` -- `. This check
// reads the comments of every file `eslint .` lints, outside ESLint: a bare block
// `/* eslint-disable */` turns off local/disable-reason too, so the rule alone cannot report it.
// An inline config comment (`/* eslint rule: off */`) is banned: rules are set in eslint.config.ts.
// The comments come from the TypeScript parser (strings and templates are not comments); a .vue
// file is read as its <script> blocks plus the HTML comments of its template, which
// vue-eslint-parser also reads as directives.
const LINTED_FILE = /\.(?:ts|mts|cts|tsx|js|mjs|cjs|jsx|vue)$/
const DIRECTIVE_COMMENT = /^\s*(eslint-disable(?:-next-line|-line)?|eslint-enable|eslint)(?:\s|$)/
const DESCRIPTION = /\s-{2,}\s/

/** The comments of a script: `{ text, pos }`, text without the comment markers. */
function scriptComments(text, fileName) {
    const kind = /\.[jt]sx$/.test(fileName) ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, false, kind)
    const ranges = new Map()
    const collect = (found) => {
        for (const range of found ?? []) ranges.set(range.pos, range)
    }
    const visit = (node) => {
        collect(ts.getLeadingCommentRanges(text, node.getFullStart()))
        collect(ts.getTrailingCommentRanges(text, node.end))
        for (const child of node.getChildren(source)) visit(child)
    }
    visit(source)
    return [...ranges.values()].map(({ pos, end, kind: commentKind }) => ({
        pos,
        text:
            commentKind === ts.SyntaxKind.SingleLineCommentTrivia
                ? text.slice(pos + 2, end)
                : text.slice(pos + 2, end - 2),
    }))
}

/** The comments of a file, by its extension. */
function fileComments(text, fileName) {
    if (!fileName.endsWith('.vue')) return scriptComments(text, fileName)
    const comments = []
    const scripts = /(<script\b[^>]*>)([\s\S]*?)<\/script>/g
    let template = text
    for (const match of text.matchAll(scripts)) {
        const offset = match.index + match[1].length
        const lang = /\blang=["']?(tsx|jsx)/.exec(match[1])?.[1]
        for (const comment of scriptComments(match[2], `block.${lang ?? 'ts'}`)) {
            comments.push({ pos: comment.pos + offset, text: comment.text })
        }
        template = template.replace(match[0], ' '.repeat(match[0].length))
    }
    for (const match of template.matchAll(/<!--([\s\S]*?)-->/g)) {
        comments.push({ pos: match.index, text: match[1] })
    }
    return comments
}

/** The problems of the directive comments of one file. */
function directiveProblems(file, text) {
    const problems = []
    const comments = fileComments(text, file).sort((a, b) => a.pos - b.pos)
    for (const { pos, text: comment } of comments) {
        const match = DIRECTIVE_COMMENT.exec(comment)
        if (match === null) continue
        const where = `${file}:${String(text.slice(0, pos).split('\n').length)}`
        const [, directive] = match
        if (directive === 'eslint-enable') continue
        if (directive === 'eslint') {
            problems.push(
                `${where}: inline ESLint config comment; set rules in eslint.config.ts, or disable one rule with a reason`,
            )
            continue
        }
        // The white space after the directive word stays, so ` -- why` right after it splits too.
        const rest = comment.slice(match[1].length + comment.indexOf(match[1]))
        const split = DESCRIPTION.exec(rest)
        const list = split === null ? rest : rest.slice(0, split.index)
        const reason = split === null ? '' : rest.slice(split.index + split[0].length)
        if (list.trim() === '') {
            problems.push(
                `${where}: ${directive} without a rule list turns off every rule; name the rules and add \` -- <why>\``,
            )
        } else if (reason.trim() === '') {
            problems.push(
                `${where}: ${directive} without a reason; add \` -- <why>\` or fix the code`,
            )
        }
    }
    return problems
}

/**
 * The files ESLint lints under ROOT, found on disk: a project made by new-project has no Git
 * history unless --git is given, so the list cannot come from Git. A directory is skipped
 * when ESLint ignores a file in it (the global ignores: dist, node_modules, reports).
 */
async function lintedFiles(eslint) {
    const files = []
    const walk = async (dir) => {
        for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
            const path = dir === '' ? entry.name : `${dir}/${entry.name}`
            if (entry.isDirectory()) {
                if (entry.name === '.git' || entry.name === 'node_modules') continue
                if (await eslint.isPathIgnored(join(ROOT, path, '__guard_probe__.ts'))) continue
                await walk(path)
            } else if (entry.isFile() && LINTED_FILE.test(entry.name)) {
                if (!(await eslint.isPathIgnored(join(ROOT, path)))) files.push(path)
            }
        }
    }
    await walk('')
    return files.sort()
}

test('every disable directive in a linted file names its rules and a reason', async () => {
    const files = await lintedFiles(new ESLint({ cwd: ROOT }))
    const problems = []
    for (const file of files) {
        problems.push(...directiveProblems(file, readFileSync(join(ROOT, file), 'utf8')))
    }
    assert.ok(
        files.length > 500,
        `only ${String(files.length)} linted files found; the file list is wrong`,
    )
    assert.deepEqual(problems, [], `\n${problems.join('\n')}`)
})

test('directiveProblems names a bare directive, a missing reason and an inline config', () => {
    const rule = UNSAFE_ASSERTION
    assert.deepEqual(
        directiveProblems(
            'a.ts',
            [
                `// eslint-disable-next-line ${rule} -- validated by the schema above`,
                `const a = b // eslint-disable-line no-console, ${rule} --- three dashes`,
                `/* eslint-disable no-console -- a CLI */`,
                `/* eslint-enable no-console */`,
                `const s = '/* eslint-disable */ // eslint-disable-line'`,
                'const t = `// eslint-disable-next-line ${s}`',
                `// see eslint-disable in the docs`,
            ].join('\n'),
        ),
        [],
    )
    assert.deepEqual(
        directiveProblems(
            'a.ts',
            [
                '/* eslint-disable */',
                'const a = b // eslint-disable-line',
                '// eslint-disable-next-line -- a reason without rules',
                `// eslint-disable-next-line ${rule}`,
                '/* eslint-disable no-console */',
                `const c = d /* eslint-disable-line no-console -- */`,
                '/* eslint no-console: off */',
                '/*eslint-disable*/',
            ].join('\n'),
        ),
        [
            'a.ts:1: eslint-disable without a rule list turns off every rule; name the rules and add ` -- <why>`',
            'a.ts:2: eslint-disable-line without a rule list turns off every rule; name the rules and add ` -- <why>`',
            'a.ts:3: eslint-disable-next-line without a rule list turns off every rule; name the rules and add ` -- <why>`',
            'a.ts:4: eslint-disable-next-line without a reason; add ` -- <why>` or fix the code',
            'a.ts:5: eslint-disable without a reason; add ` -- <why>` or fix the code',
            'a.ts:6: eslint-disable-line without a reason; add ` -- <why>` or fix the code',
            'a.ts:7: inline ESLint config comment; set rules in eslint.config.ts, or disable one rule with a reason',
            'a.ts:8: eslint-disable without a rule list turns off every rule; name the rules and add ` -- <why>`',
        ],
    )
})

test('directiveProblems reads a bare directive at the top of a file and in .vue blocks', () => {
    assert.deepEqual(
        directiveProblems('top.ts', '/* eslint-disable */\nexport const a = 1 as never\n'),
        [
            'top.ts:1: eslint-disable without a rule list turns off every rule; name the rules and add ` -- <why>`',
        ],
    )
    assert.deepEqual(directiveProblems('top.mjs', '// eslint-disable-next-line\nfoo()\n'), [
        'top.mjs:1: eslint-disable-next-line without a rule list turns off every rule; name the rules and add ` -- <why>`',
    ])
    const vue = [
        '<template>',
        '    <!-- eslint-disable-next-line -->',
        '    <div v-html="x" />',
        '</template>',
        '<script setup lang="ts">',
        '/* eslint-disable */',
        "const s = '<!-- eslint-disable -->'",
        '</script>',
    ].join('\n')
    assert.deepEqual(directiveProblems('A.vue', vue), [
        'A.vue:2: eslint-disable-next-line without a rule list turns off every rule; name the rules and add ` -- <why>`',
        'A.vue:6: eslint-disable without a rule list turns off every rule; name the rules and add ` -- <why>`',
    ])
})
