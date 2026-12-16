import { test } from 'node:test'
import assert from 'node:assert/strict'

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import {
    codeSpansOf,
    frontmatterProblems,
    relativeLinksOf,
    resolveSpan,
    verifySkills,
} from './verify-skills.mjs'

const SKILL = `---
name: demo
description: >
    Does a demo thing. Use it when the user asks for a demo.
---

# Demo
`

/** A tree under a temporary folder: { 'path': 'content' }; returns its root. */
function tree(files) {
    const root = mkdtempSync(join(tmpdir(), 'verify-skills-'))
    for (const [path, content] of Object.entries(files)) {
        mkdirSync(dirname(join(root, path)), { recursive: true })
        writeFileSync(join(root, path), content)
    }
    return root
}

function withTree(files, check) {
    const root = tree(files)
    try {
        check(root)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
}

const context = (paths) => {
    const files = new Set(paths)
    const folders = new Set(
        paths.flatMap((path) =>
            path
                .split('/')
                .slice(0, -1)
                .map((_, i, parts) => parts.slice(0, i + 1).join('/')),
        ),
    )
    return {
        exists: (path) => files.has(path) || folders.has(path),
        fileNames: new Set(paths.map((path) => path.split('/').at(-1))),
        topLevel: new Set(['packages', 'scripts', 'docs', 'app', 'database', 'features']),
    }
}

test('code spans outside fenced blocks, with their lines', () => {
    const text = 'a `x.ts` b\n```bash\n`not/this.ts`\n```\n`y/z.md` and `w`'
    assert.deepEqual(codeSpansOf(text), [
        { text: 'x.ts', line: 1 },
        { text: 'y/z.md', line: 5 },
        { text: 'w', line: 5 },
    ])
})

test('relative links only, anchors dropped', () => {
    const text = '[a](references/a.md#top) [b](https://x.dev/b) [c](#here) [d](../d.md)'
    assert.deepEqual(relativeLinksOf(text), [
        { target: 'references/a.md', line: 1 },
        { target: '../d.md', line: 1 },
    ])
})

test('a span resolves from the root, a package root, an alias, or as a file name', () => {
    const ctx = context([
        'scripts/gen.mjs',
        'packages/backend/src/app/features/auth/jobs.ts',
        'packages/backend/src/database/transaction.ts',
        'packages/shared/src/access/index.ts',
        'packages/backend/src/app/http/route-contracts.spec.ts',
    ])
    assert.equal(resolveSpan('scripts/gen.mjs', ctx), true)
    assert.equal(resolveSpan('app/features/auth/jobs.ts', ctx), true)
    assert.equal(resolveSpan('features/auth/', ctx), true)
    assert.equal(resolveSpan('#database/transaction.js', ctx), true)
    assert.equal(resolveSpan('packages/shared/src/access/index.ts', ctx), true)
    assert.equal(resolveSpan('route-contracts.spec.ts', ctx), true)
    assert.equal(resolveSpan('transaction.js', ctx), true)

    assert.equal(resolveSpan('scripts/gone.mjs', ctx), false)
    assert.equal(resolveSpan('features/prompts/', ctx), false)
    assert.equal(resolveSpan('#app/gone.js', ctx), false)
    assert.equal(resolveSpan('gone.spec.ts', ctx), false)
})

test('placeholders, commands, specifiers and words are not paths', () => {
    const ctx = context(['scripts/gen.mjs'])
    for (const span of [
        'app/features/<name>/',
        'shared/src/features/*/contract.ts',
        'make check',
        './schemas.js',
        '../../contracts/core.js',
        '/api/notes',
        '@arktype/type',
        'local/no-brand-cast',
        'defineJob',
        '#logger',
        'https://example.com/a.ts',
        '…/x.ts',
    ]) {
        assert.equal(resolveSpan(span, ctx), null, span)
    }
})

test('frontmatter: name of the folder, a bounded description without angle brackets', () => {
    assert.deepEqual(frontmatterProblems(SKILL, 'demo'), [])
    assert.deepEqual(frontmatterProblems('# no frontmatter', 'demo'), [
        '.claude/skills/demo/SKILL.md: no frontmatter',
    ])
    assert.match(frontmatterProblems(SKILL, 'other').join('\n'), /name must be "other"/)
    assert.match(
        frontmatterProblems(SKILL.replace('a demo thing', 'a <name> thing'), 'demo').join('\n'),
        /must not hold < or >/,
    )
    const long = `---\nname: demo\ndescription: ${'x'.repeat(1025)}\n---\n`
    assert.match(frontmatterProblems(long, 'demo').join('\n'), /1025 characters/)
    assert.match(
        frontmatterProblems('---\nname: demo\ndescription:\n---\n', 'demo').join('\n'),
        /description is empty/,
    )
})

test('a tree whose skills name existing paths passes', () => {
    withTree(
        {
            'scripts/gen.mjs': '',
            '.claude/skills/demo/SKILL.md': `${SKILL}\nRun \`scripts/gen.mjs\`; see [r](references/r.md).\n`,
            '.claude/skills/demo/references/r.md': 'Also `scripts/gen.mjs`.\n',
        },
        (root) => assert.deepEqual(verifySkills(root), []),
    )
})

test('a missing path, a broken link, a reference file and a missing SKILL.md are reported', () => {
    withTree(
        {
            'scripts/gen.mjs': '',
            '.claude/skills/demo/SKILL.md': `${SKILL}\n\`scripts/gone.mjs\` [r](references/none.md)\n`,
            '.claude/skills/demo/references/r.md': '`scripts/old.mjs`\n',
            '.claude/skills/empty/notes.md': '',
        },
        (root) =>
            assert.deepEqual(verifySkills(root), [
                '.claude/skills/demo/SKILL.md:9: `scripts/gone.mjs` does not exist',
                '.claude/skills/demo/SKILL.md:9: link references/none.md does not exist',
                '.claude/skills/demo/references/r.md:1: `scripts/old.mjs` does not exist',
                '.claude/skills/empty: no SKILL.md',
            ]),
    )
})

test('no skills folder, nothing to check', () => {
    withTree({ 'scripts/gen.mjs': '' }, (root) => assert.deepEqual(verifySkills(root), []))
})
