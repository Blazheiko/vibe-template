import { configDefaults, defineConfig } from 'vitest/config'

import baseConfig from './vitest.config.ts'

// Integration tests against a real PostgreSQL with pgvector (PG_TEST_URL). The
// global setup creates a throwaway database and applies the migrations; without
// the variable every suite is skipped. Built by hand rather than with mergeConfig,
// which would concatenate the base exclude list.
export default defineConfig({
    ...baseConfig,
    test: {
        ...baseConfig.test,
        // These suites reach a real server; the unit run's connection guard is not theirs.
        setupFiles: [],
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
