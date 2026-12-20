import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

import {
    DOC_PATH,
    checkMap,
    hasSymbol,
    hasTestTitle,
    renderMap,
    sectionOf,
    validateMap,
} from './invariants.mjs'
import { INVARIANTS } from './invariants/map.mjs'
import { MUTANTS } from './mutants/catalogue.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

describe('the invariant map', () => {
    it('has 15 to 20 well-formed rows', () => {
        assert.deepEqual(validateMap(INVARIANTS), [])
        assert.ok(INVARIANTS.length >= 15 && INVARIANTS.length <= 20, String(INVARIANTS.length))
    })

    it('every file, symbol, test title and mutant id it names exists', () => {
        const errors = checkMap(
            INVARIANTS,
            root,
            MUTANTS.map((mutant) => mutant.id),
        )
        assert.deepEqual(errors, [], `\n${errors.join('\n')}`)
    })

    it(`${DOC_PATH} shows the map as it is (pnpm invariants:render rewrites it)`, () => {
        const section = sectionOf(readFileSync(join(root, DOC_PATH), 'utf8'))
        assert.equal(section, renderMap(INVARIANTS))
    })
})

describe('hasSymbol', () => {
    const source = [
        'export const repo = {',
        '    async markRead(userId) {},',
        '    countByRole: (role) => 1,',
        '}',
        'export async function run() {}',
        'export type Shape = {}',
        'const hidden = 1',
        'export { hidden as visible, other }',
        'export default describe(guard)',
    ].join('\n')

    it('finds exported declarations, export lists, default and members of an export', () => {
        for (const name of [
            'repo',
            'run',
            'Shape',
            'other',
            'default',
            'repo.markRead',
            'repo.countByRole',
        ]) {
            assert.equal(hasSymbol(source, 'a.ts', name), true, name)
        }
    })

    it('refuses a name only declared locally, a missing member and a member of a missing outer', () => {
        for (const name of ['hidden2', 'repo.update', 'missing.markRead', 'repo.markRead.x', '']) {
            assert.equal(hasSymbol(source, 'a.ts', name), false, name)
        }
        assert.equal(hasSymbol('export const runner = 1', 'a.ts', 'run'), false)
    })

    it('reads a .sql file as identifiers', () => {
        const sql = 'CREATE TRIGGER "audit_events_no_update" BEFORE UPDATE'
        assert.equal(hasSymbol(sql, 'm.sql', 'audit_events_no_update'), true)
        assert.equal(hasSymbol(sql, 'm.sql', 'audit_events_no'), false)
    })
})

describe('hasTestTitle', () => {
    it('matches the title literal right after "(" in any quote style', () => {
        const source = [
            "it('answers `used` for a used token', async () => {})",
            'it("markRead of another user\'s notification", () => {})',
            "it.each(rows)('readStoredSession answers null for %s', () => {})",
            "test(\n    'a title on its own line',\n    () => {},\n)",
            "const text = `it('a test in a template', () => {})`",
        ].join('\n')
        for (const name of [
            'answers `used` for a used token',
            "markRead of another user's notification",
            'readStoredSession answers null for %s',
            'a title on its own line',
            'a test in a template',
        ]) {
            assert.equal(hasTestTitle(source, name), true, name)
        }
    })

    it('refuses a part of a title and a string that is not a call argument', () => {
        const source = "it('lets exactly one win', () => {})\nconst x = 'not a test'"
        assert.equal(hasTestTitle(source, 'lets exactly one'), false)
        assert.equal(hasTestTitle(source, 'not a test'), false)
    })
})

describe('checkMap', () => {
    it('names the row of each missing file, symbol, test and mutant', () => {
        const dir = mkdtempSync(join(tmpdir(), 'invariants-'))
        try {
            mkdirSync(join(dir, 'src'))
            writeFileSync(join(dir, 'src/a.ts'), 'export const a = 1\n')
            writeFileSync(join(dir, 'src/a.spec.ts'), "it('holds', () => {})\n")
            const row = (overrides) => ({
                id: 'rule',
                invariant: 'i',
                mechanism: 'm',
                symbols: [{ file: 'src/a.ts', name: 'a' }],
                tests: [{ file: 'src/a.spec.ts', name: 'holds' }],
                mutants: ['known'],
                ...overrides,
            })
            assert.deepEqual(checkMap([row()], dir, ['known']), [])
            assert.deepEqual(
                checkMap(
                    [
                        row({ id: 'no-file', symbols: [{ file: 'src/b.ts', name: 'a' }] }),
                        row({ id: 'no-symbol', symbols: [{ file: 'src/a.ts', name: 'b' }] }),
                        row({ id: 'no-test', tests: [{ file: 'src/a.spec.ts', name: 'fails' }] }),
                        row({ id: 'no-mutant', mutants: ['gone'] }),
                        // A project without the optional module skips its rows.
                        row({ id: 'module-off', module: 'absent', mutants: ['gone'] }),
                    ],
                    dir,
                    ['known'],
                ),
                [
                    'no-file: file src/b.ts does not exist',
                    'no-symbol: symbol "b" not found in src/a.ts',
                    'no-test: test "fails" not found in src/a.spec.ts',
                    'no-mutant: mutant gone is not in the catalogue',
                ],
            )
        } finally {
            rmSync(dir, { recursive: true, force: true })
        }
    })

    it('reports a malformed map before reading any file', () => {
        assert.deepEqual(
            validateMap([
                {
                    id: 'Bad',
                    invariant: '',
                    mechanism: 'm',
                    symbols: [],
                    tests: [{}],
                    mutants: 'x',
                },
                {
                    id: 'Bad',
                    invariant: 'i',
                    mechanism: 'm',
                    symbols: [{ file: 'a', name: 'b' }],
                    tests: [{ file: 'a', name: 'b' }],
                    mutants: [],
                },
            ]),
            [
                'Bad: id must be kebab-case',
                'Bad: invariant is required',
                'Bad: names no symbols',
                'Bad: every entry of tests has a file and a name',
                'Bad: mutants is a list (may be empty)',
                'Bad: id must be kebab-case',
                'Bad: duplicate id',
            ],
        )
    })
})
