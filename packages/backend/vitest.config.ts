import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defaultServerConditions } from 'vite'
import { configDefaults, defineConfig } from 'vitest/config'

const packageRoot = dirname(fileURLToPath(import.meta.url))
const maxWorkers = process.env['VITEST_MAX_WORKERS']

export default defineConfig({
    test: {
        environment: 'node',
        // The default 5 s is too tight when typecheck/lint run in parallel.
        testTimeout: 15_000,
        // CI sets VITEST_MAX_WORKERS to keep runners from oversubscribing.
        // A count (`2`) or a share of the CPUs (`50%`), as Vitest's own option takes it.
        ...(maxWorkers !== undefined && maxWorkers !== ''
            ? { maxWorkers: /^\d+$/.test(maxWorkers) ? Number(maxWorkers) : maxWorkers }
            : {}),
        // *.redis.test.ts and *.pg.test.ts need a real Redis / PostgreSQL:
        // run them with `pnpm test:redis` / `pnpm test:pg`.
        exclude: [...configDefaults.exclude, 'dist/**', '**/*.redis.test.ts', '**/*.pg.test.ts'],
        // A unit test that opens a PostgreSQL connection fails (no-postgres-in-unit-tests.ts).
        setupFiles: ['./src/test-support/no-postgres-in-unit-tests.ts'],
        // Applies only with --coverage (`test:coverage`, `make coverage`, CI quality job); reporters
        // stay in the CLI script. `include` puts every source file in the report, loaded by a test
        // or not (Vitest 4+ has no `coverage.all`).
        coverage: {
            provider: 'v8',
            include: ['src/**/*.ts'],
            exclude: [
                '**/*.{spec,test}.ts',
                '**/__tests__/**',
                'src/test-support/**',
                // The import graph of the architecture specs, not shipped code.
                'src/architecture/**',
                '**/*.d.ts',
                'src/drizzle/migrations/**',
                // Barrels that only re-export.
                'src/app/repositories/index.ts',
                'src/app/transformers/index.ts',
                'src/vendor/constants/index.ts',
            ],
            // A ratchet 2–3 points below the 2026-12-03 baseline. Enforced only by the
            // coverage run (CI on the release PR dev → main), not by `make check`.
            thresholds: { statements: 69, branches: 66, functions: 63, lines: 70 },
        },
    },
    // `shared` from its src/ (the `shared-source` export condition), as `pnpm dev` reads it: a
    // change there reaches the tests without rebuilding the package. The build, the bundle graph and
    // Docker read its dist/.
    // The rest is Vitest's own default: Vite's server conditions without `module`, which points
    // some packages (@opentelemetry/api) at an ESM build Node cannot load.
    ssr: {
        resolve: {
            conditions: [
                'shared-source',
                ...defaultServerConditions.filter((condition) => condition !== 'module'),
            ],
        },
    },
    resolve: {
        alias: {
            '#app': resolve(packageRoot, 'src/app'),
            '#config': resolve(packageRoot, 'src/config'),
            '#vendor': resolve(packageRoot, 'src/vendor'),
            '#database': resolve(packageRoot, 'src/database'),
            '#drizzle': resolve(packageRoot, 'src/drizzle'),
            '#logger': resolve(packageRoot, 'src/vendor/utils/logger.ts'),
        },
    },
})
