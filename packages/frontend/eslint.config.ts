import pluginVue from 'eslint-plugin-vue'
import {
    configureVueProject,
    defineConfigWithVueTs,
    vueTsConfigs,
} from '@vue/eslint-config-typescript'
import pluginVitest from '@vitest/eslint-plugin'
import pluginPlaywright from 'eslint-plugin-playwright'
import skipFormatting from '@vue/eslint-config-prettier/skip-formatting'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import disableReason from '../../scripts/eslint-rules/disable-reason.mjs'
import noBrandCast from '../../scripts/eslint-rules/no-brand-cast.mjs'
import noJsonParseCast from '../../scripts/eslint-rules/no-json-parse-cast.mjs'

// The local rules (scripts/eslint-rules) as one plugin: ESLint refuses two different objects
// under the same plugin name for one file.
const localRules = { rules: { 'disable-reason': disableReason, 'no-brand-cast': noBrandCast } }

// To allow more languages other than `ts` in `.vue` files, uncomment the following lines:
// import { configureVueProject } from '@vue/eslint-config-typescript'
// configureVueProject({ scriptLangs: ['ts', 'tsx'] })
// More info at https://github.com/vuejs/eslint-config-typescript/#advanced-setup

// Restricted imports, one list per file group: a later block's `no-restricted-imports` replaces
// an earlier one, so each block names every pattern that still applies to its files.
const SENTRY_ONLY_IN_SERVICE = {
    group: ['@sentry/*'],
    message: 'Import Sentry only from src/utils/sentry-service.ts',
}
// The transport is reached through the clients, under any name. Its named settings
// (setCurrentUserIdProvider, setReloadHandler) stay importable.
// The module with or without an extension (`./base-api.ts`, `@/utils/base-api.js`) or a Vite
// query; `my-base-api` and `base-api-docs` are other modules.
const TRANSPORT_MODULE = '(^|[/])base-api([.][cm]?[jt]sx?)?([?].*)?$'
const TRANSPORT_ONLY_IN_CLIENT = {
    regex: TRANSPORT_MODULE,
    importNames: ['default'],
    message:
        'Call the API through a contract: callApi(contract, input) from @/utils/api-client (ADR 0005).',
}

// A Vite config loads before the `shared-source` condition applies, so `shared/*` there
// is shared/dist and keeps the values of the last `shared` build. Import the source by path.
const SHARED_SOURCE_IN_VITE_CONFIG = {
    regex: '^shared(/|$)',
    message:
        'A Vite config reads shared/dist through the package name: import ../shared/src/<module>/index instead (feat-193).',
}

const __dirname = dirname(fileURLToPath(import.meta.url))
const monorepoRootDir = resolve(__dirname, '../..')

// The type-aware presets scan .vue files from rootDir (default: cwd). Pin it to this
// package so the root `pnpm lint` (cwd = repo root) sees the same files.
// configureVueProject keeps its options in module state shared with landing's config (one
// @vue/eslint-config-typescript instance), and a key left out keeps the value of whichever config
// loaded first: every key it stores is set here and in landing. allowComponentTypeUnsafety stays
// true (the preset's default) for now: five no-unsafe-* rules off, recorded in
// scripts/eslint-guard.test.mjs with the count.
configureVueProject({
    rootDir: __dirname,
    allowComponentTypeUnsafety: true,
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

    {
        name: 'app/files-to-ignore',
        ignores: [
            '**/dist/**',
            '**/dist-e2e-mock/**',
            '**/dist-e2e-sentry/**',
            '**/dist-ssr/**',
            '**/coverage/**',
            // Playwright output: the html reports carry bundled trace-viewer scripts
            '**/playwright-report/**',
            '**/test-results/**',
        ],
    },

    {
        languageOptions: {
            parserOptions: {
                projectService: true,
                extraFileExtensions: ['.vue'],
                tsconfigRootDir: monorepoRootDir,
            },
        },
    },

    {
        files: ['**/*.{ts,mts,tsx,vue}'],
        rules: {
            // Numbers in template literals format predictably.
            '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
            // `||` on strings deliberately treats '' (empty env, empty API message) as missing.
            '@typescript-eslint/prefer-nullish-coalescing': [
                'error',
                { ignorePrimitives: { string: true } },
            ],
            'no-restricted-imports': [
                'error',
                { patterns: [SENTRY_ONLY_IN_SERVICE, TRANSPORT_ONLY_IN_CLIENT] },
            ],
        },
    },

    {
        // sentry-sdk.ts and sentry-replay.ts are the service's named imports of the SDK.
        files: [
            'src/utils/sentry-service.ts',
            'src/utils/sentry-sdk.ts',
            'src/utils/sentry-replay.ts',
        ],
        rules: {
            'no-restricted-imports': ['error', { patterns: [TRANSPORT_ONLY_IN_CLIENT] }],
        },
    },

    {
        // The shared UI primitives know no domain: no store, no API, no shared types
        // of the backend; a prop or an event carries what they need.
        files: ['src/components/ui/**/*.{ts,vue}'],
        ignores: ['src/components/ui/**/__tests__/**'],
        rules: {
            'no-restricted-imports': [
                'error',
                {
                    patterns: [
                        SENTRY_ONLY_IN_SERVICE,
                        TRANSPORT_ONLY_IN_CLIENT,
                        {
                            group: [
                                '@/stores/*',
                                '@/endpoints',
                                '@/endpoints/*',
                                '@/utils/api-*',
                                // The same through a relative path.
                                '**/stores/*',
                                '**/src/endpoints',
                                '**/src/endpoints/*',
                                '**/utils/api-*',
                                'shared',
                                'shared/*',
                            ],
                            message:
                                'A UI primitive (src/components/ui) takes data through props and events, not from a store, the API or a domain type.',
                        },
                    ],
                },
            ],
        },
    },

    {
        // The HTTP client is the one module that holds the transport; tests drive it directly.
        files: ['src/utils/api-client.ts', 'src/**/__tests__/**'],
        rules: {
            'no-restricted-imports': ['error', { patterns: [SENTRY_ONLY_IN_SERVICE] }],
        },
    },

    {
        // No request by hand. The transport (base-api.ts) is the one place that calls
        // fetch for the API; the service worker fetches for its cache.
        files: ['src/**/*.{ts,vue}'],
        ignores: ['src/utils/base-api.ts', 'src/service-worker.ts', 'src/**/__tests__/**'],
        rules: {
            'no-restricted-globals': [
                'error',
                {
                    name: 'fetch',
                    message:
                        'Call the API through a contract: callApi(contract, input) from @/utils/api-client (ADR 0005).',
                },
            ],
            'no-restricted-properties': [
                'error',
                ...['window', 'globalThis', 'self'].map((object) => ({
                    object,
                    property: 'fetch',
                    message:
                        'Call the API through a contract: callApi(contract, input) from @/utils/api-client (ADR 0005).',
                })),
            ],
        },
    },

    {
        // The API is called through contracts, never by hand:
        // - HTTP through `callApi` in utils/api-client.ts (docs/adr/0005-route-contracts.md);
        // - WS requests through `callWs` in utils/ws-client.ts, on top of the connection in
        //   composables/useWebSocketConnection.ts (docs/adr/0006-websocket-contracts.md).
        // One block on purpose: a second block with `no-restricted-syntax` for the same files
        // would replace this one, not add to it.
        files: ['src/**/*.{ts,vue}'],
        ignores: [
            'src/utils/api-client.ts',
            'src/utils/ws-client.ts',
            'src/composables/useWebSocketConnection.ts',
            'src/**/__tests__/**',
        ],
        rules: {
            'no-restricted-syntax': [
                'error',
                {
                    selector:
                        'CallExpression[callee.property.name=/^(http|upload)$/][callee.object.name=/^(baseApi|api)$/]',
                    message:
                        'Call the API through a contract: callApi(contract, input) from @/utils/api-client (ADR 0005).',
                },
                {
                    // The transport cannot be reached by a dynamic import either.
                    selector: `ImportExpression[source.value=/${TRANSPORT_MODULE}/]`,
                    message:
                        'Call the API through a contract: callApi(contract, input) from @/utils/api-client (ADR 0005).',
                },
                {
                    selector:
                        "CallExpression:matches([callee.name='websocketApi'], [callee.property.name='websocketApi'])",
                    message:
                        'Send the WS request through its contract: callWs(contract, payload) from @/utils/ws-client (ADR 0006).',
                },
            ],
        },
    },

    pluginVue.configs['flat/essential'],
    vueTsConfigs.strictTypeChecked,
    vueTsConfigs.stylisticTypeChecked,
    {
        // The same type-import and exhaustiveness rules as the root eslint.config.ts.
        files: ['**/*.{ts,mts,tsx,vue}'],
        rules: {
            '@typescript-eslint/switch-exhaustiveness-check': 'error',
            // An `as` that narrows is a claim the compiler cannot check; the files that had reports
            // when the rule was enabled are counted in the root eslint-suppressions.json, which
            // only shrinks (documentation/reference/toolchain.md).
            '@typescript-eslint/no-unsafe-type-assertion': 'error',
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
        // Tests: no-op mocks and assertions on fixtures the test has just created.
        files: ['src/**/__tests__/**', 'e2e/**', 'e2e-*/**'],
        rules: {
            '@typescript-eslint/no-empty-function': 'off',
            '@typescript-eslint/no-non-null-assertion': 'off',
        },
    },

    {
        ...pluginVitest.configs.recommended,
        files: ['src/**/__tests__/**'],
    },

    {
        // Every Playwright suite (e2e, e2e-csp, e2e-live, e2e-security,
        // e2e-stale-build).
        ...pluginPlaywright.configs['flat/recommended'],
        files: ['e2e/**/*.{test,spec}.{js,ts,jsx,tsx}', 'e2e-*/**/*.{test,spec}.{js,ts,jsx,tsx}'],
    },
    {
        // `test.skip(!moduleInstalled('x'), reason)` is a condition of the project, not a test left
        // out: the specs of the base do not assume the modules of `full`.
        files: ['e2e/**/*.{test,spec}.{js,ts,jsx,tsx}'],
        rules: { 'playwright/no-skipped-test': ['warn', { allowConditional: true }] },
    },
    {
        files: ['vite.*.ts', 'vitest.config.ts'],
        rules: {
            'no-restricted-imports': [
                'error',
                {
                    patterns: [
                        SENTRY_ONLY_IN_SERVICE,
                        TRANSPORT_ONLY_IN_CLIENT,
                        SHARED_SOURCE_IN_VITE_CONFIG,
                    ],
                },
            ],
        },
    },
    {
        // ADR 0007: a branded value (EntityId, IsoDateTime…) comes from a guard, a
        // schema or a constructor of shared/brand, never from a cast or a type predicate here
        // ; `as unknown as` stays only with a reason. The tests may cast.
        // .mts / .tsx too. The root-level files (vite.*.ts, the Playwright
        // configs) too, as in landing; the tests and e2e suites stay out.
        files: ['**/*.{ts,mts,tsx,vue}'],
        ignores: ['src/**/__tests__/**', 'e2e/**', 'e2e-*/**'],
        plugins: { local: localRules },
        rules: { 'local/no-brand-cast': 'error' },
    },
    {
        // A <template> expression has no type information, so no-brand-cast cannot tell a brand
        // there: a template takes no `as` cast at all.
        files: ['src/**/*.vue'],
        ignores: ['src/**/__tests__/**'],
        rules: {
            'vue/no-restricted-syntax': [
                'error',
                {
                    selector: 'TSAsExpression, TSTypeAssertion',
                    message:
                        'No type cast in a template: narrow the value in <script> (a branded value comes from a guard or a constructor, ADR 0007).',
                },
            ],
        },
    },
    {
        // Window.alert/confirm/prompt block the page and cannot be styled or tested;
        // the app answers next to the field, in a status, or with ConfirmDialog.
        files: ['src/**/*.{ts,mts,tsx,vue}'],
        ignores: ['src/**/__tests__/**'],
        rules: {
            'no-alert': 'error',
        },
    },
    {
        files: ['src/types/i18n.d.ts'],
        rules: {
            '@typescript-eslint/no-empty-object-type': 'off',
        },
    },
    {
        // External JSON is parsed into `unknown` (parseJson of shared/utils) and narrowed,
        // never cast: `JSON.parse(raw) as T` is banned outside tests (scripts/eslint-rules).
        files: ['**/*.{ts,mts,tsx,vue}'],
        ignores: ['src/**/__tests__/**', 'e2e/**', 'e2e-*/**'],
        plugins: { 'json-boundary': { rules: { 'no-parse-cast': noJsonParseCast } } },
        rules: { 'json-boundary/no-parse-cast': 'error' },
    },
    {
        // A test narrows the fixtures and mocks it has just built (partial fakes, `as never`).
        files: ['src/**/__tests__/**', 'src/**/*.spec.ts', 'e2e/**', 'e2e-*/**'],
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
