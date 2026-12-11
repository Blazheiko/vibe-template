import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { STEPS, SUITES, clearSuiteOutput, runSteps, selectSteps } from './live-e2e.mjs'

// Runs the real step list with the given steps failing; returns the outcomes, the exit code and
// the order in which the steps ran.
const runWith = (failing) => {
    const ran = []
    const result = runSteps(STEPS, (step) => {
        ran.push(step.id)
        return !failing.includes(step.id)
    })
    return { ...result, ran }
}

test('a clean run runs every step in order and exits 0', () => {
    const { outcomes, code, ran } = runWith([])
    assert.deepEqual(ran, ['build', 'live', 'live-passkey', 'build-prefix', 'live-prefix'])
    assert.ok(Object.values(outcomes).every((outcome) => outcome === 'success'))
    assert.equal(code, 0)
})

test('a failed base suite does not stop the other suites, and the run fails', () => {
    const { outcomes, code, ran } = runWith(['live'])
    assert.deepEqual(ran, ['build', 'live', 'live-passkey', 'build-prefix', 'live-prefix'])
    assert.equal(outcomes.live, 'failure')
    assert.equal(outcomes['live-passkey'], 'success')
    assert.equal(outcomes['live-prefix'], 'success')
    assert.equal(code, 1)
})

test('a failed base build skips the suites that need it, the prefix build still runs', () => {
    const { outcomes, code, ran } = runWith(['build'])
    assert.deepEqual(ran, ['build', 'build-prefix', 'live-prefix'])
    assert.deepEqual(outcomes, {
        build: 'failure',
        live: 'skipped',
        'live-passkey': 'skipped',
        'build-prefix': 'success',
        'live-prefix': 'success',
    })
    assert.equal(code, 1)
})

test('a failed prefix build skips only the prefix suite', () => {
    const { outcomes, code, ran } = runWith(['build-prefix'])
    assert.deepEqual(ran, ['build', 'live', 'live-passkey', 'build-prefix'])
    assert.equal(outcomes['live-prefix'], 'skipped')
    assert.equal(code, 1)
})

test('a failed last suite fails the run', () => {
    assert.equal(runWith(['live-prefix']).code, 1)
})

// A suite skipped in this run must not leave the report of an earlier run behind, where
// it would read as this run's result.
test('clearSuiteOutput removes the old report and results of every live suite, nothing else', () => {
    const root = mkdtempSync(join(tmpdir(), 'live-e2e-'))
    try {
        for (const suite of SUITES) {
            mkdirSync(join(root, 'playwright-report', suite), { recursive: true })
            writeFileSync(join(root, 'playwright-report', suite, 'index.html'), 'old')
            mkdirSync(join(root, 'test-results', suite), { recursive: true })
            writeFileSync(join(root, 'test-results', suite, 'trace.zip'), 'old')
        }
        writeFileSync(join(root, 'playwright-report', 'index.html'), 'mock suite')
        mkdirSync(join(root, 'test-results', 'mock'), { recursive: true })

        clearSuiteOutput(root)

        for (const suite of SUITES) {
            assert.equal(existsSync(join(root, 'playwright-report', suite)), false)
            assert.equal(existsSync(join(root, 'test-results', suite)), false)
        }
        assert.equal(existsSync(join(root, 'playwright-report', 'index.html')), true)
        assert.equal(existsSync(join(root, 'test-results', 'mock')), true)
        clearSuiteOutput(root) // nothing left to remove: no error
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

test('SUITES names every suite step', () => {
    assert.deepEqual(
        SUITES,
        STEPS.filter((step) => step.needs !== undefined).map((step) => step.id),
    )
})

const ids = (steps) => steps.map((step) => step.id)

test('selectSteps without suites keeps every step', () => {
    assert.deepEqual(ids(selectSteps(STEPS, [])), ids(STEPS))
})

test('selectSteps runs a suite after the build it needs, nothing else', () => {
    assert.deepEqual(ids(selectSteps(STEPS, ['live-passkey'])), ['build', 'live-passkey'])
    assert.deepEqual(ids(selectSteps(STEPS, ['live-prefix'])), ['build-prefix', 'live-prefix'])
    assert.deepEqual(ids(selectSteps(STEPS, ['live'])), ['build', 'live'])
})

test('selectSteps keeps the order of STEPS and one build for two suites', () => {
    assert.deepEqual(ids(selectSteps(STEPS, ['live-passkey', 'live'])), [
        'build',
        'live',
        'live-passkey',
    ])
})

test('selectSteps refuses an id that is not a suite', () => {
    assert.throws(() => selectSteps(STEPS, ['build']), /unknown suite: build/)
    assert.throws(() => selectSteps(STEPS, ['nope']), /unknown suite: nope/)
})

test('a selected suite with a failed build is skipped and fails the run', () => {
    const result = runSteps(
        selectSteps(STEPS, ['live-prefix']),
        (step) => step.id !== 'build-prefix',
    )
    assert.deepEqual(result.outcomes, { 'build-prefix': 'failure', 'live-prefix': 'skipped' })
    assert.equal(result.code, 1)
})

test('clearSuiteOutput with suites removes only theirs: a selective run keeps the others', () => {
    const root = mkdtempSync(join(tmpdir(), 'live-e2e-'))
    try {
        for (const suite of SUITES) {
            mkdirSync(join(root, 'playwright-report', suite), { recursive: true })
            mkdirSync(join(root, 'test-results', suite), { recursive: true })
        }
        const selected = selectSteps(STEPS, ['live-prefix'])
            .filter((step) => SUITES.includes(step.id))
            .map((step) => step.id)
        assert.deepEqual(selected, ['live-prefix'])

        clearSuiteOutput(root, selected)

        assert.equal(existsSync(join(root, 'playwright-report', 'live-prefix')), false)
        assert.equal(existsSync(join(root, 'test-results', 'live-prefix')), false)
        for (const suite of ['live', 'live-passkey']) {
            assert.equal(existsSync(join(root, 'playwright-report', suite)), true)
            assert.equal(existsSync(join(root, 'test-results', suite)), true)
        }
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})
