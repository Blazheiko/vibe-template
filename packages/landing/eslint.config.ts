import { globalIgnores } from 'eslint/config'
import {
    configureVueProject,
    defineConfigWithVueTs,
    vueTsConfigs,
} from '@vue/eslint-config-typescript'
import pluginVue from 'eslint-plugin-vue'
import pluginPlaywright from 'eslint-plugin-playwright'
import pluginVitest from '@vitest/eslint-plugin'
import skipFormatting from '@vue/eslint-config-prettier/skip-formatting'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import disableReason from '../../scripts/eslint-rules/disable-reason.mjs'
import noBrandCast from '../../scripts/eslint-rules/no-brand-cast.mjs'
import noJsonParseCast from '../../scripts/eslint-rules/no-json-parse-cast.mjs'

// The local rules (scripts/eslint-rules) as one plugin: ESLint refuses two different objects
// under the same plugin name for one file.
const localRules = { rules: { 'disable-reason': disableReason, 'no-brand-cast': noBrandCast } }

const __dirname = dirname(fileURLToPath(import.meta.url))
const monorepoRootDir = resolve(__dirname, '../..')

// The type-aware presets scan .vue files from rootDir (default: cwd). Pin it to this
// package so the root `pnpm lint` (cwd = repo root) sees the same files.
// allowComponentTypeUnsafety: false keeps the no-unsafe-* rules on (the preset turns five of them
// off for .ts and .vue by default); the one call they cannot type carries its disable comment.
// The options live in module state shared with frontend's config, so every key it stores is set
// explicitly in both configs: neither depends on which one loads first.
configureVueProject({
    rootDir: __dirname,
    allowComponentTypeUnsafety: false,
    tsSyntaxInTemplates: true,
    scriptLangs: ['ts'],
})

export default defineConfigWithVueTs(
    // A disable directive that no longer suppresses anything (or names an unknown rule) fails.
    { linterOptions: { reportUnusedDisableDirectives: 'error' } },
    {
        name: 'app/files-to-lint',
        files: ['**/*.{ts,mts,tsx,vue}'],
    },

    globalIgnores([
        '**/dist/**',
        '**/dist-ssr/**',
        '**/coverage/**',
        '**/playwright-report/**',
        '**/test-results/**',
        '**/*.js',
    ]),

    {
        languageOptions: {
            parserOptions: {
                projectService: true,
                extraFileExtensions: ['.vue'],
                tsconfigRootDir: monorepoRootDir,
            },
        },
    },

    pluginVue.configs['flat/recommended'],
    vueTsConfigs.strictTypeChecked,
    vueTsConfigs.stylisticTypeChecked,
    {
        // The same type-import, exhaustiveness and boolean-condition rules as the root eslint.config.ts.
        files: ['**/*.{ts,mts,tsx,vue}'],
        rules: {
            '@typescript-eslint/switch-exhaustiveness-check': 'error',
            // An `as` that narrows is a claim the compiler cannot check; the files that had reports
            // when the rule was enabled are counted in the root eslint-suppressions.json, which
            // only shrinks (documentation/reference/toolchain.md).
            '@typescript-eslint/no-unsafe-type-assertion': 'error',
            '@typescript-eslint/strict-boolean-expressions': [
                'error',
                { allowString: false, allowNumber: false, allowNullableObject: false },
            ],
            '@typescript-eslint/consistent-type-imports': [
                'error',
                { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
            ],
            '@typescript-eslint/consistent-type-exports': [
                'error',
                { fixMixedExportsWithInlineTypeSpecifier: true },
            ],
        },
    },
    {
        files: ['**/*.{ts,mts,tsx,vue}'],
        rules: {
            '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
        },
    },
    {
        // There is no client entry, so Vite never injects a component's <style> into the page:
        // styles live in src/styles/*.css, linked from index.html.
        files: ['src/**/*.vue'],
        rules: {
            'vue/no-restricted-block': [
                'error',
                {
                    element: 'style',
                    message:
                        'The landing has no client entry, so a <style> block never reaches the page: put the CSS in src/styles/.',
                },
            ],
        },
    },
    {
        // A Vite config loads before the `shared-source` condition applies, so `shared/*` there
        // is shared/dist. The plugin modules under build/ are part of the config.
        files: ['vite.config.ts', 'vitest.config.ts', 'build/**/*.ts'],
        rules: {
            'no-restricted-imports': [
                'error',
                {
                    patterns: [
                        {
                            regex: '^shared(/|$)',
                            message:
                                'A Vite config reads shared/dist through the package name: import ../shared/src/<module>/index instead (feat-193).',
                        },
                    ],
                },
            ],
        },
    },
    {
        files: ['src/**/__tests__/**', 'build/**/__tests__/**', 'e2e/**'],
        rules: {
            '@typescript-eslint/no-non-null-assertion': 'off',
        },
    },
    {
        ...pluginPlaywright.configs['flat/recommended'],
        files: ['e2e/**/*.ts'],
    },
    {
        files: ['eslint.config.ts'],
        languageOptions: {
            parserOptions: {
                projectService: true,
                allowDefaultProject: true,
                tsconfigRootDir: monorepoRootDir,
            },
        },
    },
    {
        // External JSON is parsed into `unknown` (parseJson of shared/utils) and narrowed,
        // never cast: `JSON.parse(raw) as T` is banned outside tests (scripts/eslint-rules).
        files: ['**/*.{ts,mts,tsx,vue}'],
        ignores: ['src/**/__tests__/**', 'build/**/__tests__/**', 'e2e/**'],
        plugins: { 'json-boundary': { rules: { 'no-parse-cast': noJsonParseCast } } },
        rules: { 'json-boundary/no-parse-cast': 'error' },
    },
    {
        // ADR 0007: a branded value comes from a guard, a schema or a constructor of
        // shared/brand, never from a cast or a type predicate here; `as unknown as` stays only
        // with a reason. The tests may cast (the rule skips them too, TEST_FILES).
        files: ['**/*.{ts,mts,tsx,vue}'],
        ignores: ['src/**/__tests__/**', 'build/**/__tests__/**', 'e2e/**'],
        plugins: { local: localRules },
        rules: { 'local/no-brand-cast': 'error' },
    },
    {
        // A forgotten .only fails lint here too, not only the `test` script
        // (--allowOnly=false).
        files: ['src/**/__tests__/**', 'build/**/__tests__/**'],
        plugins: { vitest: pluginVitest },
        rules: {
            'vitest/no-focused-tests': 'error',
            // A .skip or .todo shows in the lint output without failing it.
            'vitest/no-disabled-tests': 'warn',
            // A helper named expect* counts as an assertion (the same option as the backend).
            'vitest/expect-expect': [
                'error',
                { assertFunctionNames: ['expect', 'expect*', 'expectTypeOf'] },
            ],
            'vitest/no-identical-title': 'error',
            'vitest/no-conditional-expect': 'error',
        },
    },
    {
        // A test narrows the fixtures and mocks it has just built (partial fakes, `as never`).
        files: ['src/**/__tests__/**', 'build/**/__tests__/**', 'e2e/**'],
        rules: { '@typescript-eslint/no-unsafe-type-assertion': 'off' },
    },
    {
        // A disable of no-unsafe-type-assertion says why after ` -- ` (scripts/eslint-rules/
        // disable-reason.mjs): leaving the ratchet takes a fix or a reason a reviewer can weigh.
        // Tests too: the rule is off there, so such a directive would be unused anyway.
        files: ['**/*.{ts,mts,tsx,vue}'],
        plugins: { local: localRules },
        rules: { 'local/disable-reason': 'error' },
    },
    skipFormatting,
)
