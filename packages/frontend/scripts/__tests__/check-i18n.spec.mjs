// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { analyse, flatten, parametersOf, scanSource } from '../check-i18n.mjs'

const en = { a: { b: 'Hello {name}', c: 'Two' }, list: { x: 'X', y: 'Y' } }
const same = (tree) => JSON.parse(JSON.stringify(tree))

const run = (sources, locales = { en, pl: same(en) }, extra = {}) =>
    analyse({ locales, sources, dynamicExceptions: [], unusedExceptions: [], ...extra })

describe('flatten and parametersOf', () => {
    it('flattens a tree to dotted keys', () => {
        expect([...flatten(en).keys()]).toEqual(['a.b', 'a.c', 'list.x', 'list.y'])
    })

    it('lists the parameters of every form of a plural message', () => {
        expect(parametersOf('{n} item | {n} items of {owner}')).toEqual(['n', 'owner'])
    })
})

describe('scanSource', () => {
    it('reads static keys of t, $t, te and keypath', () => {
        const scan = scanSource(`t('a.b') {{ $t("a.c") }} te('list.x') <i18n-t keypath="list.y" />`)
        expect(scan.calls.map((c) => c.key)).toEqual(['a.b', 'a.c', 'list.x', 'list.y'])
    })

    it('does not take a method named t or a word ending in t for a call', () => {
        expect(scanSource(`x.t('a.b'); cart('a.c'); format('a.b')`).calls).toEqual([])
    })

    it('reads a dynamic prefix from a template literal and from a concatenation', () => {
        const scan = scanSource('t(`list.${k}`) t("list." + k)')
        expect(scan.dynamic.map((d) => d.prefix)).toEqual(['list.', 'list.'])
    })

    it('reports a call whose key is computed', () => {
        expect(scanSource('t(keyOf(x))').unknown).toHaveLength(1)
    })

    it('finds key-shaped literals even after an apostrophe in a comment', () => {
        const scan = scanSource(`// it's here\nconst k = 'a.b'`)
        expect([...scan.literals]).toEqual(['a.b'])
    })
})

describe('analyse', () => {
    const read = { file: 'x.vue', text: `t('a.b') t('a.c') t('list.x') t('list.y')` }

    it('is clean when the locales agree and every key is read', () => {
        expect(run([read])).toEqual({ errors: [], warnings: [] })
    })

    it('fails a key a locale lacks and a key en does not have', () => {
        const pl = { a: { b: 'Cześć {name}' }, list: en.list, extra: { k: 'x' } }
        const { errors } = run([read], { en, pl })
        expect(errors).toContain('pl: missing key a.c')
        expect(errors).toContain('pl: key extra.k is not in en')
    })

    it('fails a message whose parameters differ', () => {
        const pl = same(en)
        pl.a.b = 'Cześć {imie}'
        expect(run([read], { en, pl }).errors).toEqual([
            'pl: a.b has parameters {imie}, en has {name}',
        ])
    })

    it('fails a static key en does not have, with its place', () => {
        const { errors } = run([read, { file: 'y.vue', text: `\n t('a.zzz')` }])
        expect(errors).toEqual(['y.vue:2: key a.zzz is not in en'])
    })

    it('fails a dynamic prefix that matches no key', () => {
        const { errors } = run([read, { file: 'y.vue', text: 't(`nope.${k}`)' }])
        expect(errors).toEqual(['y.vue:1: dynamic key "nope.…" matches no key in en'])
    })

    it('treats the keys under a dynamic prefix as used', () => {
        const sources = [{ file: 'y.vue', text: "t('a.b') t('a.c') t(`list.${k}`)" }]
        expect(run(sources)).toEqual({ errors: [], warnings: [] })
    })

    it('fails t(variable) unless the file is listed with a reason', () => {
        const sources = [read, { file: 'z.vue', text: 't(link.labelKey)' }]
        expect(run(sources).errors).toHaveLength(1)
        const listed = run(sources, undefined, {
            dynamicExceptions: [{ file: 'z.vue', reason: 'a table of literals' }],
        })
        expect(listed.errors).toEqual([])
    })

    it('counts a key named by a literal anywhere as read', () => {
        const sources = [
            { file: 'm.ts', text: "const rows = [{ labelKey: 'list.x' }, 'list.y', 'a.b', 'a.c']" },
        ]
        expect(run(sources)).toEqual({ errors: [], warnings: [] })
    })

    it('warns about a key nothing reads, unless its prefix is excepted', () => {
        const sources = [{ file: 'y.vue', text: "t('a.b') t('a.c')" }]
        expect(run(sources).warnings).toEqual(['unused key list.x', 'unused key list.y'])
        const excepted = run(sources, undefined, {
            unusedExceptions: [{ prefix: 'list.', reason: 'read by a computed key' }],
        })
        expect(excepted.warnings).toEqual([])
    })
})
