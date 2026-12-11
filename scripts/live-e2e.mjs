#!/usr/bin/env node
// The three live E2E suites of the frontend:
// `pnpm --filter frontend test:e2e:live [suite...]` runs this from packages/frontend. Each step is
// a pnpm script of that package. Without arguments every suite runs; with suite ids
// (`live`, `live-passkey`, `live-prefix`) only those, each after the build it needs. A suite runs
// when the build it needs succeeded, even if an earlier suite failed, so one failure does not hide
// the state of the others; the exit code is 1 when any step failed. The e2e-live job of
// .github/workflows/ci.yml runs the build and `live` as separate steps; the nightly
// .github/workflows/e2e-extra.yml runs `test:e2e:live live-passkey` and `test:e2e:live live-prefix`.
//
// The database and the backend are started by each config's Playwright webServer, so a failure
// to prepare the database or start the server shows up as a failed suite, not as a failed build.
import { spawnSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

// `needs`: the build whose success the step requires. The prefix build does not depend on the
// base build: it builds everything again with API_PATH_PREFIX=v2/api.
export const STEPS = [
    { id: 'build', script: 'test:e2e:live:build' },
    { id: 'live', script: 'test:e2e:live:base', needs: 'build' },
    { id: 'live-passkey', script: 'test:e2e:live:passkey', needs: 'build' },
    { id: 'build-prefix', script: 'test:e2e:live:build-prefix' },
    { id: 'live-prefix', script: 'test:e2e:live:prefix', needs: 'build-prefix' },
]

// The suite steps; each writes playwright-report/<suite>/ and test-results/<suite>/.
export const SUITES = STEPS.filter((step) => step.needs !== undefined).map((step) => step.id)

/**
 * The steps that run `suites` (suite ids; none: every suite), each preceded by the build it
 * needs, in the order of `steps`. Throws on an id that is not a suite.
 */
export function selectSteps(steps, suites) {
    if (suites.length === 0) return steps
    const known = steps.filter((step) => step.needs !== undefined).map((step) => step.id)
    const unknown = suites.filter((suite) => !known.includes(suite))
    if (unknown.length > 0) {
        throw new Error(`unknown suite: ${unknown.join(', ')} (suites: ${known.join(', ')})`)
    }
    const builds = steps.filter((step) => suites.includes(step.id)).map((step) => step.needs)
    return steps.filter((step) => suites.includes(step.id) || builds.includes(step.id))
}

/**
 * Removes the report and results of `suites` (default: every live suite) under `frontendRoot`:
 * a suite of this run that is skipped (its build failed) would otherwise leave the html report of
 * an earlier run, which reads as this run's result. Suites not in this run keep their output, and
 * so does every other suite's (the mock e2e report).
 */
export function clearSuiteOutput(frontendRoot, suites = SUITES) {
    for (const suite of suites) {
        rmSync(join(frontendRoot, 'playwright-report', suite), { recursive: true, force: true })
        rmSync(join(frontendRoot, 'test-results', suite), { recursive: true, force: true })
    }
}

/**
 * Runs the steps in order. `run(step)` returns true when the step succeeded.
 * Returns the outcome of every step ('success', 'failure' or 'skipped') and the exit code.
 */
export function runSteps(steps, run) {
    const outcomes = {}
    for (const step of steps) {
        if (step.needs !== undefined && outcomes[step.needs] !== 'success') {
            outcomes[step.id] = 'skipped'
            continue
        }
        outcomes[step.id] = run(step) ? 'success' : 'failure'
    }
    const failed = Object.values(outcomes).some((outcome) => outcome !== 'success')
    return { outcomes, code: failed ? 1 : 0 }
}

function runScript(step) {
    console.log(`\n[live-e2e] ${step.id}: pnpm run ${step.script}`)
    const result = spawnSync('pnpm', ['run', step.script], { stdio: 'inherit' })
    if (result.error) console.error(`[live-e2e] ${step.id}: ${result.error.message}`)
    return result.status === 0
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    let steps
    try {
        steps = selectSteps(
            STEPS,
            process.argv.slice(2).filter((arg) => arg !== '--'),
        )
    } catch (error) {
        console.error(`[live-e2e] ${error.message}`)
        process.exit(2)
    }
    clearSuiteOutput(
        fileURLToPath(new URL('../packages/frontend/', import.meta.url)),
        steps.filter((step) => SUITES.includes(step.id)).map((step) => step.id),
    )
    const { outcomes, code } = runSteps(steps, runScript)
    console.log('\n[live-e2e] summary')
    for (const step of steps) console.log(`  ${step.id.padEnd(13)} ${outcomes[step.id]}`)
    process.exit(code)
}
