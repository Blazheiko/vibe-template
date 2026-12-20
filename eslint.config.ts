import eslint from '@eslint/js'
import tseslint from 'typescript-eslint'
import globals from 'globals'
import pluginVitest from '@vitest/eslint-plugin'

import { builtinModules } from 'node:module'

import disableReason from './scripts/eslint-rules/disable-reason.mjs'
import noBrandCast from './scripts/eslint-rules/no-brand-cast.mjs'
import noFloatingResult from './scripts/eslint-rules/no-floating-result.mjs'
import noJsonParseCast from './scripts/eslint-rules/no-json-parse-cast.mjs'

// The local rules (scripts/eslint-rules) as one plugin: ESLint refuses two different objects
// under the same plugin name for one file.
const localRules = {
    rules: {
        'disable-reason': disableReason,
        'no-brand-cast': noBrandCast,
        'no-floating-result': noFloatingResult,
    },
}

// docs/adr/0005-route-contracts.md, 0006: a route of the application is declared through its
// contract with the schemas next to the route (`defineRoute` / `defineWsRoute` of
// app/http/contract-route.ts). The schema-only helpers are for the tests of the HTTP and WS
// machinery.
const ROUTE_CONTRACT_IMPORT_PATHS = [
    {
        name: '#vendor/routing/define-raw-route.js',
        message:
            'Declare the route through its contract: defineRoute from #app/http/contract-route.js, schemas next to the route (ADR 0005).',
    },
    {
        name: '#vendor/routing/define-ws-route.js',
        message:
            'Declare the WS route through its contract: defineWsRoute from #app/http/contract-route.js, schemas next to the route (ADR 0006).',
    },
]

// Node built-ins only with the node: prefix ('node:crypto', not 'crypto'). The legacy
// _http_* / _stream_* / _tls_* names are importable without the prefix too, so they stay in the
// list.
const NODE_BUILTIN_IMPORT_PATHS = builtinModules
    .filter((name) => !name.startsWith('node:'))
    .map((name) => ({
        name,
        message: `Import Node built-ins with the node: prefix: 'node:${name}'.`,
    }))

// test-support and architecture (the import graph of the architecture specs) are left out of the
// build (tsconfig.build.json), so production backend code cannot import them.
const TEST_SUPPORT_IMPORT_PATTERN = {
    regex: '(^|/)(test-support|architecture)(/|$)',
    message: 'test-support and architecture are for tests only and are not part of the build.',
}

// Inside vendor, imports go through #vendor/* (no ../) and the logger through
// #vendor/utils/logger.js (#logger stays the alias of the rest of the backend).
const VENDOR_LOGGER_IMPORT_PATH = {
    name: '#logger',
    message: 'Inside vendor import the logger from #vendor/utils/logger.js.',
}
const VENDOR_RELATIVE_IMPORT_PATTERN = {
    regex: '^\\.\\./',
    message: 'Inside vendor import through #vendor/* instead of ../.',
}

// packages/frontend and packages/landing have their own eslint.config.ts: ESLint 10
// lints each file with the nearest config, so blocks for those packages do not belong here.
export default tseslint.config(
    // A disable directive that no longer suppresses anything (or names an unknown rule) fails.
    { linterOptions: { reportUnusedDisableDirectives: 'error' } },
    {
        ignores: [
            '**/dist/**',
            '**/dist-e2e-mock/**',
            '**/dist-e2e-sentry/**',
            '**/node_modules/**',
            // local agent worktrees and settings (git-ignored): each worktree is a whole copy of
            // the repository and would be linted twice
            '.claude/**',
            // the SPA copied into the backend by scripts/prod-local.sh and the Dockerfile
            'packages/backend/public/**',
            '**/coverage/**',
            '**/coverage-pg/**',
            '**/coverage-redis/**',
            // Playwright output: the html reports carry bundled trace-viewer scripts
            '**/playwright-report/**',
            '**/test-results/**',
            '**/generated/**',
            'documentation/.vitepress/cache/**',
            'eslint.config.ts',
            // typed fixtures of the tests of the local rules (their own tsconfig)
            'scripts/eslint-rules/fixtures/**',
            // the type declaration of a local rule for the frontend's eslint.config.ts
            'scripts/eslint-rules/*.d.mts',
        ],
    },

    eslint.configs.recommended,

    ...tseslint.configs.strictTypeChecked,
    ...tseslint.configs.stylisticTypeChecked,

    {
        languageOptions: {
            parserOptions: {
                projectService: true,
                extraFileExtensions: ['.vue'],
                tsconfigRootDir: import.meta.dirname,
            },
        },
        rules: {
            '@typescript-eslint/explicit-function-return-type': 'error',
            '@typescript-eslint/explicit-module-boundary-types': 'error',
            '@typescript-eslint/no-explicit-any': 'error',
            '@typescript-eslint/no-unsafe-assignment': 'error',
            '@typescript-eslint/no-unsafe-call': 'error',
            '@typescript-eslint/no-unsafe-member-access': 'error',
            '@typescript-eslint/no-unsafe-return': 'error',
            // An `as` that narrows (unknown or a wider type to a narrower one) is a claim the
            // compiler cannot check. The files that had reports when the rule was enabled are
            // listed with their counts in eslint-suppressions.json, which only shrinks
            // (documentation/reference/toolchain.md, "Ratchet небезпечних приведень").
            '@typescript-eslint/no-unsafe-type-assertion': 'error',
            '@typescript-eslint/strict-boolean-expressions': [
                'error',
                {
                    allowString: false,
                    allowNumber: false,
                    allowNullableObject: false,
                },
            ],
            '@typescript-eslint/switch-exhaustiveness-check': 'error',
            '@typescript-eslint/consistent-type-imports': [
                'error',
                { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
            ],
            '@typescript-eslint/consistent-type-exports': [
                'error',
                { fixMixedExportsWithInlineTypeSpecifier: true },
            ],
            '@typescript-eslint/no-unused-vars': [
                'error',
                { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
            ],
        },
    },
    {
        // ADR 0007: a branded type (UserId, PasskeyId, EntityId…) comes from its
        // constructor module or a schema, never from a cast or a type predicate in the code that
        // uses it; `as unknown as` stays only with a reason. The constructor modules
        // and the tests, the places that may cast, are listed in the rule (CONSTRUCTOR_MODULES,
        // TEST_FILES); the tests are also left out here, so the rule does not run there.
        files: ['packages/backend/src/**/*.ts', 'packages/shared/src/**/*.ts'],
        ignores: [
            'packages/backend/src/test-support/**',
            'packages/backend/**/*.spec.ts',
            'packages/backend/**/*.test.ts',
        ],
        plugins: { local: localRules },
        rules: { 'local/no-brand-cast': 'error' },
    },
    {
        // ADR 0007: the brand constructor modules (CONSTRUCTOR_MODULES of no-brand-cast, backend and
        // shared) are where a branded value is made, and making it is an `as Brand`: the cast is
        // their contract, checked by their guards and tests. These modules hold constructors and
        // guards only; any other code with a cast belongs elsewhere.
        files: [
            'packages/shared/src/brand/**/*.ts',
            'packages/shared/src/brands/**/*.ts',
            'packages/backend/src/app/shared/domain/**/*.ts',
            'packages/backend/src/database/ids.ts',
        ],
        rules: { '@typescript-eslint/no-unsafe-type-assertion': 'off' },
    },
    {
        // ADR 0004: a better-result Result that is computed and dropped is an
        // unhandled expected error. `shared` has no Results. Tests are out of scope: there a
        // service call made only for its side effect (the "arrange" step) is deliberate, and a
        // swallowed error fails the assertions that follow.
        files: ['packages/backend/src/**/*.ts'],
        ignores: [
            'packages/backend/**/*.spec.ts',
            'packages/backend/**/*.test.ts',
            'packages/backend/src/test-support/**',
        ],
        plugins: { local: localRules },
        rules: { 'local/no-floating-result': 'error' },
    },
    {
        // A disable of no-unsafe-type-assertion says why after ` -- ` (scripts/eslint-rules/
        // disable-reason.mjs): leaving the ratchet takes a fix or a reason a reviewer can weigh.
        // Tests too: the rule is off there, so such a directive would be unused anyway.
        files: ['**/*.{ts,mts,cts,tsx}'],
        plugins: { local: localRules },
        rules: { 'local/disable-reason': 'error' },
    },
    {
        // External JSON is parsed into `unknown` (parseJson of shared/utils) and narrowed,
        // never cast: `JSON.parse(raw) as T` is banned outside tests. Its own rule, not an entry of
        // no-restricted-syntax, so a block that sets that rule cannot drop it (see the rule).
        files: ['**/*.{ts,mts,cts,tsx}'],
        ignores: ['**/*.spec.ts', '**/*.test.ts', 'packages/backend/src/test-support/**'],
        plugins: { 'json-boundary': { rules: { 'no-parse-cast': noJsonParseCast } } },
        rules: { 'json-boundary/no-parse-cast': 'error' },
    },
    {
        // Plain JS (tests of `shared`, scripts, tool configs): the recommended rules, no type
        // information (there is no tsconfig for these files).
        files: ['**/*.js', '**/*.mjs', '**/*.cjs'],
        extends: [tseslint.configs.disableTypeChecked],
        languageOptions: { globals: globals.node },
        rules: {
            // Type annotations belong to TypeScript.
            '@typescript-eslint/explicit-function-return-type': 'off',
            '@typescript-eslint/explicit-module-boundary-types': 'off',
            '@typescript-eslint/no-unused-vars': [
                'error',
                { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
            ],
        },
    },
    {
        // The backend's tool configs are typed by their own tsconfig (part of the
        // backend `typecheck`), which the project service does not find from the package root.
        files: [
            'packages/backend/drizzle.config.ts',
            'packages/backend/vitest.config.ts',
            'packages/backend/vitest.pg.config.ts',
            'packages/backend/vitest.redis.config.ts',
        ],
        languageOptions: {
            parserOptions: {
                projectService: false,
                project: './packages/backend/tsconfig.tools.json',
                tsconfigRootDir: import.meta.dirname,
            },
        },
    },
    {
        // Backend tests: mocks and fixtures. Production backend code gets the full rule set.
        files: [
            'packages/backend/**/*.spec.ts',
            'packages/backend/**/*.test.ts',
            'packages/backend/src/test-support/**/*.ts',
        ],
        rules: {
            // Return types of test callbacks and mock factories add noise, not safety.
            '@typescript-eslint/explicit-function-return-type': 'off',
            // Partial fakes of uWS, drizzle and ioredis objects.
            '@typescript-eslint/no-explicit-any': 'off',
            // No-op mocks and async mocks that resolve immediately.
            '@typescript-eslint/no-empty-function': 'off',
            '@typescript-eslint/require-await': 'off',
            // Assertions on fixtures the test has just created.
            '@typescript-eslint/no-non-null-assertion': 'off',
            // Resetting env and mock registries between tests.
            '@typescript-eslint/no-dynamic-delete': 'off',
            // Narrowing the fakes and fixtures a test has just built (partial uWS, drizzle and
            // ioredis objects, `as never`); test-support is left out of the build.
            '@typescript-eslint/no-unsafe-type-assertion': 'off',
        },
    },
    {
        // Make check runs neither the PG nor the Redis suite, so lint is the only local
        // guard against a forgotten .only there; the unit suite also fails on it (--allowOnly=false).
        files: ['packages/backend/**/*.spec.ts', 'packages/backend/**/*.test.ts'],
        plugins: { vitest: pluginVitest },
        rules: {
            'vitest/no-focused-tests': 'error',
            // A .skip or .todo shows in the lint output without failing it; describe.skipIf (the
            // PG and Redis suites without their service) is not reported.
            'vitest/no-disabled-tests': 'warn',
            // A helper named expect* (expectError, expect413) counts as an assertion.
            'vitest/expect-expect': [
                'error',
                { assertFunctionNames: ['expect', 'expect*', 'expectTypeOf'] },
            ],
            'vitest/no-identical-title': 'error',
        },
    },
    {
        // An expect inside if/catch/&& silently does not run when the branch is not taken.
        // Error for every backend test except the files that had reports when the rule was enabled
        // (2026-12-04). This list only shrinks: fix a file and remove it, never add one.
        files: ['packages/backend/**/*.spec.ts', 'packages/backend/**/*.test.ts'],
        // Sorted; 174 reports in 43 files on 2026-12-04.
        ignores: [
            'packages/backend/src/app/features/account/account-sessions-http.pg.test.ts',
            'packages/backend/src/app/features/auth/auth-phone-foundation.spec.ts',
            'packages/backend/src/app/features/auth/auth-service.contract.spec.ts',
            'packages/backend/src/app/features/auth/auth-service.regression.spec.ts',
            'packages/backend/src/app/features/auth/auth-service.spec.ts',
            'packages/backend/src/app/features/auth/auth-service.throttle-contract.spec.ts',
            'packages/backend/src/app/features/auth/email-verification-service.contract.spec.ts',
            'packages/backend/src/app/features/auth/email-verification-service.spec.ts',
            'packages/backend/src/app/features/auth/email-verification-service.throttle-contract.spec.ts',
            'packages/backend/src/app/features/auth/one-time-token-race.pg.test.ts',
            'packages/backend/src/app/features/auth/password-reset-service.contract.spec.ts',
            'packages/backend/src/app/features/auth/password-reset-service.spec.ts',
            'packages/backend/src/app/features/auth/password-reset-service.throttle-contract.spec.ts',
            'packages/backend/src/app/features/auth/session-revocation.pg.test.ts',
            'packages/backend/src/app/features/mfa/mfa-sign-in-http.pg.test.ts',
            'packages/backend/src/app/features/mfa/mfa-ticket.redis.test.ts',
            'packages/backend/src/app/features/mfa/passkey-service.pg.test.ts',
            'packages/backend/src/app/features/mfa/staff-factor-removal.pg.test.ts',
            'packages/backend/src/app/features/mfa/totp-service.pg.test.ts',
            'packages/backend/src/app/features/oauth/mfa-oauth.pg.test.ts',
            'packages/backend/src/app/features/oauth/oauth-service.spec.ts',
            'packages/backend/src/app/features/support/knowledge-base-service.spec.ts',
            'packages/backend/src/app/features/support/support-service.spec.ts',
            'packages/backend/src/app/http/permission-guard.spec.ts',
            'packages/backend/src/app/http/recovery-routes.spec.ts',
            'packages/backend/src/app/http/ws-permission-guard.spec.ts',
            'packages/backend/src/app/realtime/admin-ws-channel-service.spec.ts',
            'packages/backend/src/app/realtime/ws-role-sync.spec.ts',
            'packages/backend/src/app/shared/errors/app-error-payload.spec.ts',
            'packages/backend/src/app/shared/notifications/email-service.spec.ts',
            'packages/backend/src/app/shared/notifications/security-mail-independence.spec.ts',
            'packages/backend/src/database/redis-rate-limit.redis.test.ts',
            'packages/backend/src/scripts/mfa-keys-env.spec.ts',
            'packages/backend/src/vendor/start/rate-limit.transport.spec.ts',
            'packages/backend/src/vendor/start/server-csp.spec.ts',
            'packages/backend/src/vendor/start/static-server-csp.spec.ts',
            'packages/backend/src/vendor/start/upload-limits.transport.spec.ts',
            'packages/backend/src/vendor/utils/rate-limit/redis-sliding-log.redis.test.ts',
            'packages/backend/src/vendor/utils/session/session-store.redis.test.ts',
            'packages/backend/src/vendor/validation/flatten-query.spec.ts',
        ],
        plugins: { vitest: pluginVitest },
        rules: {
            'vitest/no-conditional-expect': 'error',
        },
    },
    // no-restricted-imports: a later block that sets the rule for the same file replaces its
    // options, it does not add to them. So every block below repeats the lists that apply to its
    // files, and a new restriction goes into each block that covers the file.
    {
        // ADR 0005/0006 and node: built-ins for the backend, tests left out.
        files: ['packages/backend/src/**/*.ts'],
        ignores: [
            '**/*.spec.ts',
            '**/*.test.ts',
            'packages/backend/src/vendor/routing/define-raw-route.ts',
            'packages/backend/src/vendor/routing/define-ws-route.ts',
        ],
        rules: {
            'no-restricted-imports': [
                'error',
                {
                    paths: [...ROUTE_CONTRACT_IMPORT_PATHS, ...NODE_BUILTIN_IMPORT_PATHS],
                    patterns: [TEST_SUPPORT_IMPORT_PATTERN],
                },
            ],
        },
    },
    {
        // The rules of vendor (VENDOR_LOGGER_IMPORT_PATH, VENDOR_RELATIVE_IMPORT_PATTERN). Repeats
        // the lists of the backend block above, see the note on no-restricted-imports.
        files: ['packages/backend/src/vendor/**/*.ts'],
        ignores: [
            '**/*.spec.ts',
            '**/*.test.ts',
            'packages/backend/src/vendor/routing/define-raw-route.ts',
            'packages/backend/src/vendor/routing/define-ws-route.ts',
        ],
        rules: {
            'no-restricted-imports': [
                'error',
                {
                    paths: [
                        ...ROUTE_CONTRACT_IMPORT_PATHS,
                        ...NODE_BUILTIN_IMPORT_PATHS,
                        VENDOR_LOGGER_IMPORT_PATH,
                    ],
                    patterns: [TEST_SUPPORT_IMPORT_PATTERN, VENDOR_RELATIVE_IMPORT_PATTERN],
                },
            ],
        },
    },
    {
        // The two route helpers themselves: the rules of vendor without the ban on the route
        // helpers (ROUTE_CONTRACT_IMPORT_PATHS).
        files: [
            'packages/backend/src/vendor/routing/define-raw-route.ts',
            'packages/backend/src/vendor/routing/define-ws-route.ts',
        ],
        rules: {
            'no-restricted-imports': [
                'error',
                {
                    paths: [...NODE_BUILTIN_IMPORT_PATHS, VENDOR_LOGGER_IMPORT_PATH],
                    patterns: [TEST_SUPPORT_IMPORT_PATTERN, VENDOR_RELATIVE_IMPORT_PATTERN],
                },
            ],
        },
    },
    {
        // ioredis takes an expiry as a bare number, so EX seconds and
        // PX milliseconds mix up silently. App code sets an expiry through the typed helpers of
        // vendor/utils/redis/redis-ttl.ts. The session layer in vendor/ too.
        files: ['packages/backend/src/**/*.ts'],
        ignores: [
            '**/*.spec.ts',
            '**/*.test.ts',
            'packages/backend/src/vendor/utils/redis/redis-ttl.ts',
        ],
        rules: {
            'no-restricted-syntax': [
                'error',
                {
                    selector:
                        'CallExpression[callee.property.name=/^(setex|psetex|expire|pexpire|expireat|pexpireat|getex)$/]',
                    message:
                        'Set a Redis expiry through vendor/utils/redis/redis-ttl.ts: its helpers take Seconds or Milliseconds.',
                },
                {
                    selector:
                        "CallExpression[callee.property.name='set'] > Literal[value=/^(EX|PX|EXAT|PXAT)$/i]",
                    message:
                        'Set a Redis expiry through vendor/utils/redis/redis-ttl.ts: its helpers take Seconds or Milliseconds.',
                },
                // The import() form of TEST_SUPPORT_IMPORT_PATTERN, which no-restricted-imports
                // does not see (layering.spec.ts holds the same rule for every import form).
                {
                    selector:
                        'ImportExpression[source.value=/(^|\\/)(test-support|architecture)(\\/|$)/]',
                    message: TEST_SUPPORT_IMPORT_PATTERN.message,
                },
            ],
        },
    },
    {
        // Backend app invariants. Configuration is read in packages/backend/src/config
        // only, and the current instant comes from nowUnixMs() (shared/brand), so it is a UnixMs
        // and fake timers still apply. No other block sets no-restricted-properties for these
        // files; a later one that does replaces these options (see the no-restricted-imports note).
        files: ['packages/backend/src/app/**/*.ts'],
        ignores: ['**/*.spec.ts', '**/*.test.ts'],
        rules: {
            'no-restricted-properties': [
                'error',
                {
                    object: 'process',
                    property: 'env',
                    message:
                        'Read configuration in packages/backend/src/config (#config/*) and import it here.',
                },
                {
                    object: 'Date',
                    property: 'now',
                    message:
                        "Use nowUnixMs() from 'shared/brand': the current instant as a UnixMs.",
                },
            ],
        },
    },
    {
        files: ['**/*.spec.ts', '**/*.test.ts'],
        rules: {
            '@typescript-eslint/no-unsafe-assignment': 'off',
            '@typescript-eslint/no-unsafe-call': 'off',
            '@typescript-eslint/no-unsafe-member-access': 'off',
            '@typescript-eslint/no-unsafe-argument': 'off',
            '@typescript-eslint/no-unsafe-return': 'off',
            // A test narrows the fixtures and mocks it has just built (partial fakes, `as never`).
            '@typescript-eslint/no-unsafe-type-assertion': 'off',
        },
    },
)
