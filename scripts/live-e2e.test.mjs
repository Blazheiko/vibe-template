import { test } from 'node:test'
import assert from 'node:assert/strict'

import { STEPS, runSteps } from './live-e2e.mjs'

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
