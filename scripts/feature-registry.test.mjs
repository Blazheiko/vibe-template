import { test } from 'node:test'
import assert from 'node:assert/strict'

import { finishFeature, formatId, idNumbers, nextIds, parsePrs } from './feature-registry.mjs'

const list = () => ({
    schema: { fields: ['id'] },
    features: [
        { id: 'feat-010', name: 'Ten', status: 'in_progress', evidence: '' },
        { id: 'feat-011', name: 'Eleven', status: 'not-started', evidence: '' },
    ],
})
const archive = () => ({
    note: 'index',
    features: [{ id: 'feat-009', name: 'Nine', status: 'done', prs: ['#1'], evidence: 'ok' }],
})

test('every feat-NNN named in a text counts, whatever surrounds it', () => {
    const text = '"id": "feat-010"\nrefs/remotes/origin/fix/feat-1204-x\nfollow-up of feat-007.'
    assert.deepEqual(idNumbers(text), [10, 1204, 7])
    assert.deepEqual(idNumbers('feat-12 feat-x'), [])
})

test('the next id follows the highest one, padded to three digits', () => {
    assert.deepEqual(nextIds([7, 472, 461]), ['feat-473'])
    assert.deepEqual(nextIds([9], 3), ['feat-010', 'feat-011', 'feat-012'])
    assert.deepEqual(nextIds([]), ['feat-001'])
    assert.equal(formatId(1000), 'feat-1000')
})

test('PR numbers get their # and lose the blanks', () => {
    assert.deepEqual(parsePrs('#12, 13,'), ['#12', '#13'])
    assert.deepEqual(parsePrs(undefined), [])
})

test('finishing moves the row to the end of the archive and leaves the rest', () => {
    const next = finishFeature(list(), archive(), {
        id: 'feat-010',
        prs: ['#5'],
        evidence: ' make check exit 0 ',
    })
    assert.deepEqual(
        next.list.features.map((f) => f.id),
        ['feat-011'],
    )
    assert.deepEqual(next.list.schema, list().schema)
    assert.equal(next.archive.note, 'index')
    assert.deepEqual(next.archive.features.at(-1), {
        id: 'feat-010',
        name: 'Ten',
        status: 'done',
        prs: ['#5'],
        evidence: 'make check exit 0',
    })
})

test('a cancelled feature may have no PR', () => {
    const next = finishFeature(list(), archive(), {
        id: 'feat-011',
        prs: [],
        evidence: 'replaced by feat-012',
        status: 'cancelled',
    })
    assert.equal(next.archive.features.at(-1).status, 'cancelled')
})

test('finishing refuses what would break the registry', () => {
    const base = { id: 'feat-010', prs: ['#5'], evidence: 'ok' }
    const refuses = (options, message) =>
        assert.throws(() => finishFeature(list(), archive(), { ...base, ...options }), message)
    refuses({ id: 'feat-099' }, /has no row/)
    refuses({ id: 'feat-10' }, /not a feature id/)
    refuses({ prs: [] }, /names its PR/)
    refuses({ prs: ['5'] }, /not a PR number/)
    refuses({ evidence: '  ' }, /evidence is empty/)
    refuses({ evidence: 'a\nb' }, /one line/)
    refuses({ status: 'review' }, /done or cancelled/)
    const archived = { ...archive(), features: [...archive().features, { id: 'feat-010' }] }
    assert.throws(() => finishFeature(list(), archived, base), /already in/)
})
