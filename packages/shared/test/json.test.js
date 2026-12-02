import { test } from 'node:test'
import assert from 'node:assert/strict'

import { parseJson } from '../dist/utils/index.js'

// feat-325: external JSON (storage, Redis, a file) is read into `unknown`; a broken entry is the
// same as a missing one, and the caller checks the shape before use.

test('parseJson returns the parsed value', () => {
    assert.deepEqual(parseJson('{"a":1,"b":[true,null]}'), { a: 1, b: [true, null] })
    assert.equal(parseJson('"text"'), 'text')
})

test('parseJson keeps JSON null and numbers as values (the caller narrows them)', () => {
    assert.equal(parseJson('null'), null)
    assert.equal(parseJson('42'), 42)
})

test('parseJson returns undefined for broken input and never throws', () => {
    for (const raw of ['', '{', '{"a":', 'undefined', "{'a':1}", 'NaN', '[1,]']) {
        assert.doesNotThrow(() => parseJson(raw), raw)
        assert.equal(parseJson(raw), undefined, raw)
    }
})
