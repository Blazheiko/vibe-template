import { test } from 'node:test'
import assert from 'node:assert/strict'

import { describeRun, exitCodeFor, summarize, vitestEnv } from './test-summary.mjs'

const file = (n) => ({ assertionResults: Array.from({ length: n }, () => ({})) })

test('counts executed, failed and skipped tests and the files that ran none', () => {
    const summary = summarize({
        numPassedTests: 10,
        numFailedTests: 1,
        numPendingTests: 3,
        testResults: [file(8), file(3), file(0)],
    })
    assert.deepEqual(summary, { executed: 11, failed: 1, skipped: 3, emptyFiles: 1, files: 3 })
})

test('a report of skipped suites has nothing executed', () => {
    const summary = summarize({ numPendingTests: 6, testResults: [file(0), file(0)] })
    assert.equal(summary.executed, 0)
    assert.equal(summary.emptyFiles, 2)
})

test('a run without the URL is not verified, whatever the counts', () => {
    const run = describeRun('pg', summarize({ numPassedTests: 5, testResults: [file(5)] }), {})
    assert.equal(run.verified, false)
    assert.match(run.line, /SKIPPED, NOT VERIFIED: PG_TEST_URL is not set/)
})

test('a run with the URL and no executed test is not verified', () => {
    const run = describeRun('redis', summarize({ testResults: [file(0)] }), {
        REDIS_TEST_URL: 'redis://x',
    })
    assert.equal(run.verified, false)
    assert.match(run.line, /no test executed/)
})

test('a verified run prints the counts', () => {
    const summary = summarize({
        numPassedTests: 4,
        numPendingTests: 1,
        testResults: [file(5)],
    })
    const run = describeRun('pg', summary, { PG_TEST_URL: 'postgres://x' })
    assert.equal(run.verified, true)
    assert.equal(run.line, 'test-summary: pg executed 4, skipped 1, failed 0')
})

test('vitest gets one worker whatever the caller set, and the rest of the environment', () => {
    const env = { VITEST_MAX_WORKERS: '2', REDIS_TEST_URL: 'redis://x' }
    assert.deepEqual(vitestEnv(env), { VITEST_MAX_WORKERS: '1', REDIS_TEST_URL: 'redis://x' })
    assert.equal(vitestEnv({}).VITEST_MAX_WORKERS, '1')
    assert.equal(env.VITEST_MAX_WORKERS, '2')
})

test('exit code: vitest failure wins, REQUIRE fails an unverified run, otherwise 0', () => {
    assert.equal(exitCodeFor({ vitestCode: 1, verified: true, require: false }), 1)
    assert.equal(exitCodeFor({ vitestCode: 0, verified: false, require: false }), 0)
    assert.equal(exitCodeFor({ vitestCode: 0, verified: false, require: true }), 1)
    assert.equal(exitCodeFor({ vitestCode: 0, verified: true, require: true }), 0)
})
