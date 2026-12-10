import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { buildSidebar, entriesOf, localeOf, pageOf } from '../../.vitepress/sidebar.ts'

const GROUPS = [{ id: 'g', title: 'G', roots: ['/guide/'] }]

describe('sidebar metadata (shared by the build and docs:verify)', () => {
    it('reads one entry, a list, and the opt-out', () => {
        assert.deepEqual(entriesOf('a.md', { group: 'g', order: 10 }), [{ group: 'g', order: 10 }])
        assert.equal(
            entriesOf('a.md', [
                { group: 'g', order: 1 },
                { group: 'h', order: 2, label: 'L' },
            ]).length,
            2,
        )
        assert.deepEqual(entriesOf('a.md', false), [])
        assert.equal(pageOf('a.md', '---\nsidebar: false\n---\n# A\n').optOut, true)
        assert.equal(pageOf('a.md', '# A\n').optOut, false)
    })

    it('refuses an empty list and a malformed entry', () => {
        assert.throws(() => entriesOf('a.md', []), /sidebar: false/)
        assert.throws(() => entriesOf('a.md', { group: 'g' }), /order: number/)
    })

    it('takes only configured locale folders for locales', () => {
        assert.equal(localeOf('en/guide/a.md'), 'en')
        assert.equal(localeOf('ui/example.md'), '')
        assert.equal(localeOf('guide/en.md'), '')
    })

    it('puts a page of a two-letter folder into the root sidebar', () => {
        const page = pageOf(
            'ui/example.md',
            '---\nsidebar:\n    group: g\n    order: 1\n---\n# Example\n',
        )
        const sidebar = buildSidebar([page], GROUPS, '')
        assert.deepEqual(sidebar['/guide/'], [
            { text: 'G', items: [{ text: 'Example', link: '/ui/example' }] },
        ])
    })

    it('fails on an unknown group', () => {
        const page = pageOf('a.md', '---\nsidebar:\n    group: nope\n    order: 1\n---\n# A\n')
        assert.throws(() => buildSidebar([page], GROUPS, ''), /unknown sidebar group "nope"/)
    })

    it('ignores a `# ` line inside the frontmatter for the heading', () => {
        assert.equal(
            pageOf('a.md', '---\n# note\nsidebar: false\n---\n# Real `x`\n').title,
            'Real x',
        )
    })
})
