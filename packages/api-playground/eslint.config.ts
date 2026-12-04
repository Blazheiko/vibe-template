import { globalIgnores } from 'eslint/config'
import {
    configureVueProject,
    defineConfigWithVueTs,
    vueTsConfigs,
} from '@vue/eslint-config-typescript'
import pluginVue from 'eslint-plugin-vue'
import pluginVitest from '@vitest/eslint-plugin'
import skipFormatting from '@vue/eslint-config-prettier/skip-formatting'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import noBrandCast from '../../scripts/eslint-rules/no-brand-cast.mjs'
import noJsonParseCast from '../../scripts/eslint-rules/no-json-parse-cast.mjs'

// The local rules (scripts/eslint-rules) as one plugin: ESLint refuses two different objects
// under the same plugin name for one file.
const localRules = { rules: { 'no-brand-cast': noBrandCast } }

const __dirname = dirname(fileURLToPath(import.meta.url))
const monorepoRootDir = resolve(__dirname, '../..')

// The type-aware presets scan .vue files from rootDir (default: cwd). Pin it to this
// package so the root `pnpm lint` (cwd = repo root) sees the same files.
configureVueProject({ rootDir: __dirname })

export default defineConfigWithVueTs(
    // A disable directive that no longer suppresses anything (or names an unknown rule) fails.
    { linterOptions: { reportUnusedDisableDirectives: 'error' } },
    {
        name: 'app/files-to-lint',
        files: ['**/*.{ts,mts,tsx,vue}'],
    },

    globalIgnores(['**/dist/**', '**/dist-ssr/**', '**/coverage/**', '**/*.js']),

    {
        languageOptions: {
            parserOptions: {
                projectService: true,
                extraFileExtensions: ['.vue'],
                tsconfigRootDir: monorepoRootDir,
            },
        },
    },

    pluginVue.configs['flat/essential'],
    vueTsConfigs.strictTypeChecked,
    vueTsConfigs.stylisticTypeChecked,
    {
        // feat-322: the same type-import and exhaustiveness rules as the root eslint.config.ts.
        files: ['**/*.{ts,mts,tsx,vue}'],
        rules: {
            '@typescript-eslint/switch-exhaustiveness-check': 'error',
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
            // Numbers in template literals format predictably.
            '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
            // `||` on primitives is deliberate: '' (empty setting), 0 (no HTTP status) and
            // false (no search match) fall through to the next value; `??` would not.
            '@typescript-eslint/prefer-nullish-coalescing': [
                'error',
                { ignorePrimitives: { string: true, number: true, boolean: true } },
            ],
        },
    },
    {
        // Tests: no-op mocks and assertions on fixtures the test has just created.
        files: ['src/**/__tests__/**'],
        rules: {
            '@typescript-eslint/no-empty-function': 'off',
            '@typescript-eslint/no-non-null-assertion': 'off',
        },
    },
    {
        // feat-193: a Vite config loads before the `shared-source` condition applies, so
        // `shared/*` there is shared/dist. Import the source by path (see frontend/vite.product.ts).
        files: ['vite.config.ts', 'vitest.config.ts'],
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
        files: ['eslint.config.ts', 'vite.sw.config.ts'],
        languageOptions: {
            parserOptions: {
                projectService: true,
                allowDefaultProject: true,
                tsconfigRootDir: monorepoRootDir,
            },
        },
    },
    {
        // feat-325: external JSON is parsed into `unknown` (parseJson of shared/utils) and narrowed,
        // never cast: `JSON.parse(raw) as T` is banned outside tests (scripts/eslint-rules).
        files: ['**/*.{ts,mts,tsx,vue}'],
        ignores: ['src/**/__tests__/**'],
        plugins: { 'json-boundary': { rules: { 'no-parse-cast': noJsonParseCast } } },
        rules: { 'json-boundary/no-parse-cast': 'error' },
    },
    {
        // ADR 0007 (feat-327): a branded value comes from a guard, a schema or a constructor of
        // shared/brand, never from a cast or a type predicate here; `as unknown as` stays only
        // with a reason. The tests may cast (the rule skips them too, TEST_FILES).
        files: ['**/*.{ts,mts,tsx,vue}'],
        ignores: ['src/**/__tests__/**'],
        plugins: { local: localRules },
        rules: { 'local/no-brand-cast': 'error' },
    },
    {
        // feat-341: a forgotten .only fails lint here too, not only the `test` script
        // (--allowOnly=false).
        files: ['src/**/__tests__/**'],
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
    skipFormatting,
)
