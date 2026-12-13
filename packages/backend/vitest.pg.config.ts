import { configDefaults, defineConfig } from 'vitest/config'

import baseConfig from './vitest.config.ts'

// Integration tests against a real PostgreSQL (PG_TEST_URL; the support module's migration needs
// pgvector there, POSTGRES_IMAGE). The global setup creates a throwaway database and applies the
// migrations; without
// the variable every suite is skipped. Built by hand rather than with mergeConfig,
// which would concatenate the base exclude list.
export default defineConfig({
    ...baseConfig,
    test: {
        ...baseConfig.test,
        // These suites reach a real server; the unit run's connection guard is not theirs.
        setupFiles: ['./src/test-support/strict-error-reasons.ts'],
        include: ['src/**/*.pg.test.ts'],
        exclude: [...configDefaults.exclude, 'dist/**'],
        globalSetup: ['./src/test-support/pg-global-setup.ts'],
        fileParallelism: false,
        // Own report directory, so a --coverage run does not overwrite the unit report in
        // coverage/; no thresholds: the global ones are for the unit run.
        coverage: {
            ...baseConfig.test?.coverage,
            reportsDirectory: 'coverage-pg',
            thresholds: {},
        },
    },
})
