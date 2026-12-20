import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

import {
    applyEdits,
    countOccurrences,
    dataComment,
    decideStatus,
    editedFiles,
    isDecisiveFailure,
    missingModule,
    parseArgs,
    readPreviousResults,
    readVitestReport,
    renderSection,
    replaceSection,
    shorten,
    stopGroups,
    REPORT_BEGIN,
    REPORT_END,
    summarizePass,
    validateCatalogue,
} from './mutants.mjs'
import { MUTANTS } from './mutants/catalogue.mjs'
import { namesOf, renderFiles } from './gen-resource.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
// A project made without an optional module (new-project, base profile) has none of its files:
// its mutants are left out here as the runner leaves them out (NOT_VERIFIED).
const installed = MUTANTS.filter((entry) => missingModule(entry, root) === null)

const mutant = (overrides = {}) => ({
    id: 'owner-x',
    category: 'owner check',
    description: 'd',
    file: 'a.ts',
    edits: [{ search: 'a', replace: 'b' }],
    checks: { unit: ['src/x.spec.ts'] },
    targets: [{ file: 'src/x.spec.ts', name: 'refuses' }],
    ...overrides,
})

describe('the catalogue', () => {
    it('is well formed and has 10 to 15 domain mutants, plus those of the generators', () => {
        assert.deepEqual(validateCatalogue(MUTANTS), [])
        const domain = MUTANTS.filter((entry) => entry.generate === undefined)
        assert.ok(domain.length >= 10 && domain.length <= 15, String(domain.length))
    })

    it('every edit applies exactly once to the current tree, so no mutant is INVALID', () => {
        for (const entry of installed) {
            const contents = new Map(
                editedFiles(entry)
                    .filter((file) => existsSync(join(root, file)))
                    .map((file) => [file, readFileSync(join(root, file), 'utf8')]),
            )
            const applied = applyEdits(contents, entry.edits, entry.file)
            assert.equal(applied.ok, true, `${entry.id}: ${applied.reason ?? ''}`)
        }
    })

    it('every target test file exists, or is one the generator of the mutant writes', () => {
        for (const entry of installed) {
            if (entry.generate !== undefined) {
                const written = entry.generate.flatMap(([command, script, name]) => {
                    assert.deepEqual([command, script], ['pnpm', 'gen:resource'], entry.id)
                    return renderFiles(namesOf(name)).map((file) => file.path)
                })
                for (const target of entry.targets) {
                    assert.ok(
                        written.includes(`packages/backend/${target.file}`),
                        `${entry.id}: ${target.file}`,
                    )
                    // Free in this tree, so the generator runs.
                    assert.equal(existsSync(join(root, 'packages/backend', target.file)), false)
                }
                continue
            }
            for (const target of entry.targets) {
                assert.ok(
                    existsSync(join(root, 'packages/backend', target.file)),
                    `${entry.id}: ${target.file}`,
                )
            }
        }
    })
})

describe('validateCatalogue', () => {
    it('takes `generate` as a list of argv lists, and nothing else', () => {
        assert.deepEqual(
            validateCatalogue([mutant({ generate: [['pnpm', 'gen:resource', 'x']] })]),
            [],
        )
        for (const generate of [[], ['pnpm'], [[]], [['pnpm', '']], 'pnpm gen:resource x']) {
            assert.deepEqual(validateCatalogue([mutant({ generate })]), [
                'owner-x: generate is a list of commands, each a non-empty argv',
            ])
        }
    })

    it('names a duplicate id, a missing field, an empty edit and a target outside the checks', () => {
        const errors = validateCatalogue([
            mutant(),
            mutant({ description: '' }),
            mutant({ id: 'Bad id', edits: [{ search: 'same', replace: 'same' }] }),
            mutant({ id: 'other', targets: [{ file: 'src/y.spec.ts', name: 'n' }] }),
            mutant({ id: 'none', checks: {}, targets: [] }),
        ])
        assert.deepEqual(errors, [
            'owner-x: duplicate id',
            'owner-x: description is required',
            'Bad id: id must be kebab-case',
            'Bad id: an edit must change its search text',
            'other: target file src/y.spec.ts is not in its checks',
            'none: names no test file to run',
            'none: names no target test',
        ])
    })
})

describe('applyEdits', () => {
    it('counts non-overlapping occurrences', () => {
        assert.equal(countOccurrences('aaa', 'aa'), 1)
        assert.equal(countOccurrences('x', ''), 0)
    })

    it('applies edits in order, across files, the replacement taken literally', () => {
        const result = applyEdits(
            new Map([
                ['a.ts', 'one two'],
                ['b.ts', 'three'],
            ]),
            [
                { search: 'one', replace: '$&1' },
                { search: '$&1 two', replace: 'done' },
                { file: 'b.ts', search: 'three', replace: '3' },
            ],
            'a.ts',
        )
        assert.equal(result.ok, true)
        assert.equal(result.contents.get('a.ts'), 'done')
        assert.equal(result.contents.get('b.ts'), '3')
    })

    it('refuses a search found twice or not at all, and a missing file', () => {
        const contents = new Map([['a.ts', 'x x']])
        assert.match(
            applyEdits(contents, [{ search: 'x', replace: 'y' }], 'a.ts').reason,
            /found 2 times/,
        )
        assert.match(
            applyEdits(contents, [{ search: 'z', replace: 'y' }], 'a.ts').reason,
            /found 0 times/,
        )
        assert.match(
            applyEdits(contents, [{ search: 'x', replace: 'y' }], 'b.ts').reason,
            /b.ts not found/,
        )
    })

    it('lists the edited files once, in order', () => {
        const entry = mutant({
            edits: [
                { search: 'a', replace: 'b' },
                { file: 'c.ts', search: 'a', replace: 'b' },
                { search: 'c', replace: 'd' },
            ],
        })
        assert.deepEqual(editedFiles(entry), ['a.ts', 'c.ts'])
    })
})

describe('readVitestReport', () => {
    const pkg = '/w/packages/backend'
    const report = {
        testResults: [
            {
                name: `${pkg}/src/x.spec.ts`,
                status: 'failed',
                assertionResults: [
                    {
                        ancestorTitles: ['guard'],
                        title: 'refuses a stranger',
                        fullName: 'guard refuses a stranger',
                        status: 'failed',
                    },
                    {
                        ancestorTitles: ['guard'],
                        title: 'lets the owner in',
                        fullName: 'guard lets the owner in',
                        status: 'passed',
                    },
                    {
                        ancestorTitles: ['guard'],
                        title: 'is skipped',
                        fullName: 'guard is skipped',
                        status: 'skipped',
                    },
                ],
            },
            {
                name: `${pkg}/src/broken.spec.ts`,
                status: 'failed',
                message: 'Cannot find module\nstack',
                assertionResults: [],
            },
        ],
    }

    it('reads failed tests, load errors and whether each target executed', () => {
        const read = readVitestReport(
            report,
            [
                { file: 'src/x.spec.ts', name: 'refuses a stranger' },
                { file: 'src/x.spec.ts', name: 'lets the owner' },
                { file: 'src/x.spec.ts', name: 'is skipped' },
                { file: 'src/x.spec.ts', name: 'absent' },
                { file: 'src/other.spec.ts', name: 'anything' },
            ],
            pkg,
        )
        assert.deepEqual(read.failedTests, ['src/x.spec.ts > guard refuses a stranger'])
        assert.deepEqual(read.fileErrors, ['src/broken.spec.ts: Cannot find module'])
        assert.deepEqual(
            read.targets.map((t) => [t.executed, t.failed, t.why]),
            [
                [true, true, ''],
                [true, false, ''],
                [false, false, 'skipped (skipped)'],
                [false, false, 'no test of that name'],
                [false, false, 'file not in the report'],
            ],
        )
    })

    it('a skipped suite (an empty file, as describeIf registers it) leaves its target not executed', () => {
        const empty = {
            testResults: [
                { name: `${pkg}/src/a.pg.test.ts`, status: 'passed', assertionResults: [] },
            ],
        }
        const [target] = readVitestReport(
            empty,
            [{ file: 'src/a.pg.test.ts', name: 'x' }],
            pkg,
        ).targets
        assert.equal(target.executed, false)
    })
})

describe('decideStatus', () => {
    const ok = (check, targets = []) => ({ check, ok: true, targets })
    const executed = { name: 't', executed: true }
    const skipped = { name: 't', executed: false, why: 'skipped (skipped)' }
    const green = summarizePass([ok('tsc'), ok('unit', [executed])])
    const apply = { ok: true }

    it('INVALID when the edits do not apply', () => {
        assert.equal(decideStatus({ apply: { ok: false, reason: 'r' } }).status, 'INVALID')
    })

    it('NOT_VERIFIED when the control pass fails, times out or skips a target', () => {
        const failed = summarizePass([{ check: 'tsc', ok: false, detail: 'error TS1' }])
        assert.deepEqual(decideStatus({ apply, control: failed, mutated: null }), {
            status: 'NOT_VERIFIED',
            check: '',
            reason: 'control tsc failed: error TS1',
        })
        const hung = summarizePass([{ check: 'pg', ok: false, timedOut: true, detail: '600 s' }])
        assert.match(
            decideStatus({ apply, control: hung, mutated: null }).reason,
            /control pg timed out/,
        )
        const skippedControl = summarizePass([ok('pg', [skipped])])
        assert.match(
            decideStatus({ apply, control: skippedControl, mutated: null }).reason,
            /not executed \(skipped/,
        )
    })

    it('KILLED names the first failing check; TIMEOUT when it hung', () => {
        const killed = summarizePass([
            ok('tsc'),
            {
                check: 'unit',
                ok: false,
                detail: 'test: x',
                targets: [{ ...executed, failed: true }],
            },
        ])
        assert.deepEqual(decideStatus({ apply, control: green, mutated: killed }), {
            status: 'KILLED',
            check: 'unit',
            reason: 'test: x',
        })
        const hung = summarizePass([{ check: 'pg', ok: false, timedOut: true, detail: '600 s' }])
        assert.equal(decideStatus({ apply, control: green, mutated: hung }).status, 'TIMEOUT')
    })

    it('a test failure outside the targets is NOT_VERIFIED, not KILLED; a later target failure kills', () => {
        const outside = { check: 'unit', ok: false, detail: 'test: other', targets: [executed] }
        const loadError = { check: 'pg', ok: false, detail: 'no JSON report, exit 1', targets: [] }
        for (const failure of [outside, loadError]) {
            assert.equal(isDecisiveFailure(failure), false)
            assert.deepEqual(
                decideStatus({
                    apply,
                    control: green,
                    mutated: summarizePass([ok('tsc'), failure]),
                }),
                {
                    status: 'NOT_VERIFIED',
                    check: '',
                    reason: `failed outside targets: ${failure.check}: ${failure.detail}`,
                },
            )
        }
        const later = {
            check: 'pg',
            ok: false,
            detail: 'test: t',
            targets: [{ ...executed, failed: true }],
        }
        assert.deepEqual(
            decideStatus({ apply, control: green, mutated: summarizePass([outside, later]) }),
            {
                status: 'KILLED',
                check: 'pg',
                reason: 'test: t',
            },
        )
        assert.equal(isDecisiveFailure({ check: 'tsc', ok: false }), true)
        assert.equal(isDecisiveFailure({ check: 'lint', ok: true }), false)
    })

    it('a green mutated pass is SURVIVED only when its targets executed', () => {
        assert.equal(decideStatus({ apply, control: green, mutated: green }).status, 'SURVIVED')
        const skippedRun = summarizePass([ok('tsc'), ok('unit', [skipped])])
        assert.equal(
            decideStatus({ apply, control: green, mutated: skippedRun }).status,
            'NOT_VERIFIED',
        )
    })

    it('a mutant skipped up front (a module not installed) is NOT_VERIFIED with the reason', () => {
        assert.deepEqual(decideStatus({ skipReason: 'module push is not installed' }), {
            status: 'NOT_VERIFIED',
            check: '',
            reason: 'module push is not installed',
        })
    })
})

describe('missingModule', () => {
    it('names an optional module the tree lacks, null for one present or none', () => {
        assert.equal(missingModule(mutant({ module: 'no-such-module' }), root), 'no-such-module')
        assert.equal(missingModule(mutant(), root), null)
        assert.equal(
            missingModule(mutant({ module: 'push' }), join(root, 'modules', 'push')),
            'push',
        )
    })
})

describe('stopGroups', () => {
    it('sends SIGTERM to each group, then SIGKILL after the grace period to the ones still there', async () => {
        const sent = []
        const gone = new Set([2])
        const kill = (pid, signal) => {
            sent.push([pid, signal])
            if (gone.has(-pid)) throw new Error('ESRCH')
            if (signal === 'SIGTERM' && pid === -3) gone.add(3)
        }
        const waited = []
        const killed = await stopGroups([1, 2, 3], {
            kill,
            graceMs: 50,
            wait: async (ms) => {
                waited.push(ms)
            },
        })
        assert.deepEqual(waited, [50])
        assert.deepEqual(killed, [1])
        assert.deepEqual(sent, [
            [-1, 'SIGTERM'],
            [-2, 'SIGTERM'],
            [-3, 'SIGTERM'],
            [-1, 'SIGKILL'],
            [-3, 'SIGKILL'],
        ])
    })

    it('waits for nothing when no group is left', async () => {
        const killed = await stopGroups([], {
            wait: () => {
                throw new Error('should not wait')
            },
        })
        assert.deepEqual(killed, [])
    })
})

describe('parseArgs', () => {
    it('reads the options and refuses unknown ones', () => {
        assert.deepEqual(parseArgs(['--only', 'a, b', '--timeout', '30', '--keep', '--no-write']), {
            list: false,
            only: ['a', 'b'],
            keep: true,
            write: false,
            timeoutSeconds: 30,
            report: null,
        })
        assert.equal(parseArgs(['--list']).list, true)
        assert.throws(() => parseArgs(['--bogus']), /unknown argument/)
        assert.throws(() => parseArgs(['--timeout', '0']), /whole seconds/)
        assert.throws(() => parseArgs(['--only']), /needs a value/)
    })
})

describe('the report', () => {
    const result = (id, status) => ({
        id,
        category: 'c',
        description: 'd',
        files: ['f.ts'],
        sha: '0123456789abcdef',
        date: '2026-12-19',
        status,
        check: status === 'KILLED' ? 'pg' : '',
        reason: 'a | b',
        control: 'зелений (tsc)',
        commands: ['pnpm x'],
        durationMs: 1500,
    })

    it('renders rows in catalogue order with a count of every status', () => {
        const section = renderSection([result('b', 'SURVIVED'), result('a', 'KILLED')], ['a', 'b'])
        assert.ok(section.startsWith(REPORT_BEGIN) && section.endsWith(REPORT_END))
        assert.match(
            section,
            /KILLED 1, SURVIVED 1, INVALID 0, TIMEOUT 0, NOT_VERIFIED 0 \(усього 2\)/,
        )
        assert.ok(section.indexOf('| `a` |') < section.indexOf('| `b` |'))
        assert.match(section, /a \\\| b/)
        assert.match(section, /`01234567`/)
    })

    it('shortens a long reason for the table cell', () => {
        assert.equal(shorten('short'), 'short')
        assert.equal(shorten('x'.repeat(200), 10), `${'x'.repeat(9)}…`)
    })

    it('replaces only the generated section, or appends it', () => {
        const doc = `# T\n\nintro\n\n${REPORT_BEGIN}\nold\n${REPORT_END}\n\ntail\n`
        assert.equal(
            replaceSection(doc, `${REPORT_BEGIN}\nnew\n${REPORT_END}`),
            `# T\n\nintro\n\n${REPORT_BEGIN}\nnew\n${REPORT_END}\n\ntail\n`,
        )
        assert.equal(replaceSection('# T\n', 'S'), '# T\n\nS\n')
    })

    it('keeps the results in a comment that survives "--" in a reason', () => {
        const results = [{ ...result('a', 'KILLED'), reason: 'exit 1 -- see log' }]
        assert.deepEqual(readPreviousResults(`x\n${dataComment(results)}\n`), results)
        assert.ok(!dataComment(results).slice(4, -3).includes('--'))
        assert.deepEqual(readPreviousResults('no data'), [])
    })
})
