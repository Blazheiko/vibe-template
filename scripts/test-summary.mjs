#!/usr/bin/env node
// Runs the backend PostgreSQL or Redis integration suite and ends with one line that tells a
// run that exercised the database from one that skipped everything:
//
//   node scripts/test-summary.mjs pg|redis [vitest args]
//   test-summary: pg executed 412, skipped 6, failed 0
//   test-summary: pg SKIPPED, NOT VERIFIED: PG_TEST_URL is not set, 0 tests executed
//
// The suites skip without PG_TEST_URL / REDIS_TEST_URL, so a green vitest exit proves nothing on
// its own. The exit code is vitest's; with REQUIRE=1 a run that executed nothing, or that has no
// URL, fails with 1 (the release CI jobs set it).
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const KINDS = {
    pg: { script: 'test:pg', urlVar: 'PG_TEST_URL' },
    redis: { script: 'test:redis', urlVar: 'REDIS_TEST_URL' },
}

/**
 * Counts from a vitest JSON report. A skipped suite is registered empty (describe-if.ts), so its
 * file has no assertion results at all: those files are counted apart from skipped tests.
 */
export function summarize(report) {
    const files = Array.isArray(report?.testResults) ? report.testResults : []
    const emptyFiles = files.filter((file) => (file.assertionResults ?? []).length === 0).length
    const passed = report?.numPassedTests ?? 0
    const failed = report?.numFailedTests ?? 0
    return {
        executed: passed + failed,
        failed,
        skipped: (report?.numPendingTests ?? 0) + (report?.numTodoTests ?? 0),
        emptyFiles,
        files: files.length,
    }
}

/** The one-line result and whether the run counts as verified. */
export function describeRun(kind, summary, env = {}) {
    const { urlVar } = KINDS[kind]
    const urlSet = (env[urlVar] ?? '').trim() !== ''
    if (!urlSet || summary.executed === 0) {
        const why = urlSet ? 'no test executed' : `${urlVar} is not set`
        return {
            verified: false,
            line: `test-summary: ${kind} SKIPPED, NOT VERIFIED: ${why}, ${String(summary.executed)} tests executed (${String(summary.emptyFiles)} of ${String(summary.files)} files ran no test)`,
        }
    }
    const tail = summary.emptyFiles > 0 ? `, ${String(summary.emptyFiles)} files ran no test` : ''
    return {
        verified: true,
        line: `test-summary: ${kind} executed ${String(summary.executed)}, skipped ${String(summary.skipped)}, failed ${String(summary.failed)}${tail}`,
    }
}

export function exitCodeFor({ vitestCode, verified, require }) {
    if (vitestCode !== 0) return vitestCode
    return require && !verified ? 1 : 0
}

/**
 * The environment of the vitest run: one file at a time. The files share one server (CLIENT PAUSE
 * stops the writes of every Redis client), and a VITEST_MAX_WORKERS from outside would win over
 * the `fileParallelism: false` of their configs.
 */
export function vitestEnv(env) {
    return { ...env, VITEST_MAX_WORKERS: '1' }
}

function main(argv, env) {
    const [kind, ...extra] = argv
    if (kind === undefined || !(kind in KINDS)) {
        console.error('usage: test-summary.mjs pg|redis [vitest args]')
        return 2
    }
    const dir = mkdtempSync(join(tmpdir(), 'test-summary-'))
    const out = join(dir, 'report.json')
    try {
        const result = spawnSync(
            'pnpm',
            [
                '--filter',
                'backend',
                KINDS[kind].script,
                '--reporter=default',
                '--reporter=json',
                `--outputFile.json=${out}`,
                ...extra,
            ],
            { stdio: 'inherit', env: vitestEnv(env) },
        )
        const vitestCode = result.status ?? 1
        let report
        try {
            report = JSON.parse(readFileSync(out, 'utf8'))
        } catch {
            console.error(
                `test-summary: ${kind}: no report written, vitest exit ${String(vitestCode)}`,
            )
            return vitestCode === 0 ? 1 : vitestCode
        }
        const { verified, line } = describeRun(kind, summarize(report), env)
        console.log(line)
        return exitCodeFor({ vitestCode, verified, require: env['REQUIRE'] === '1' })
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    process.exit(main(process.argv.slice(2), process.env))
}
