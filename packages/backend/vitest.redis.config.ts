import { configDefaults, defineConfig } from 'vitest/config'

import baseConfig from './vitest.config.ts'

// Integration tests against a real Redis (REDIS_TEST_URL). Without the variable
// every suite is skipped; CI runs them with a Redis service. Built by hand rather
// than with mergeConfig, which would concatenate the base exclude list.
export default defineConfig({
    ...baseConfig,
    test: {
        ...baseConfig.test,
        // These suites reach a real server; the unit run's connection guard is not theirs.
        setupFiles: ['./src/test-support/strict-error-reasons.ts'],
        include: ['src/**/*.redis.test.ts'],
        exclude: [...configDefaults.exclude, 'dist/**'],
        fileParallelism: false,
        // Own report directory, so a --coverage run does not overwrite the unit report in
        // coverage/; no thresholds: the global ones are for the unit run.
        coverage: {
            ...baseConfig.test?.coverage,
            reportsDirectory: 'coverage-redis',
            thresholds: {},
        },
        testTimeout: 15_000,
    },
})
