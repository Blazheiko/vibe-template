import { test } from 'node:test'
import assert from 'node:assert/strict'

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import {
    codeSpansOf,
    commandTextsOf,
    commandsOf,
    fencedBlocksOf,
    frontmatterProblems,
    isShellBlock,
    listedSidebarGroupsOf,
    makeTargetsOf,
    relativeLinksOf,
    resolveSpan,
    sidebarGroupIdsOf,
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

test('fenced blocks: language, info string, first line and lines', () => {
    const text = [
        'a',
        '```ts:line-numbers [app.ts] {2}',
        'x',
        '```',
        'b',
        '```',
        'make dev',
        '```',
    ].join('\n')
    assert.deepEqual(fencedBlocksOf(text), [
        {
            lang: 'ts',
            info: 'ts:line-numbers [app.ts] {2}',
            start: 2,
            lines: [{ text: 'x', line: 3 }],
        },
        { lang: '', info: '', start: 6, lines: [{ text: 'make dev', line: 7 }] },
    ])
})

test('a fence closes only on the same character, no shorter, with nothing after it', () => {
    const text = [
        '````md',
        '```ts',
        'inner',
        '```',
        '````',
        '~~~bash',
        '```',
        '~~~~',
        '`after` span',
    ].join('\n')
    const blocks = fencedBlocksOf(text)
    assert.deepEqual(
        blocks.map((block) => [block.lang, block.lines.map((line) => line.text)]),
        [
            ['md', ['```ts', 'inner', '```']],
            ['bash', ['```']],
        ],
    )
    assert.deepEqual(codeSpansOf(text), [{ text: 'after', line: 9 }])
})

test('an unclosed block runs to the end; a backtick info string with a backtick is no fence', () => {
    assert.deepEqual(fencedBlocksOf('```js\na\nb').at(0)?.lines, [
        { text: 'a', line: 2 },
        { text: 'b', line: 3 },
    ])
    assert.deepEqual(fencedBlocksOf('```inline` code```'), [])
})

test('a shell block has a shell language or none, and no other info', () => {
    const [bare, bash, console_, titled, ts] = fencedBlocksOf(
        [
            '```',
            '```',
            '```bash',
            '```',
            '```console',
            '```',
            '```sh [run]',
            '```',
            '```ts',
            '```',
        ].join('\n'),
    )
    assert.deepEqual([bare, bash, console_, titled, ts].map(isShellBlock), [
        true,
        true,
        true,
        false,
        false,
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

test('commands come from spans and shell fences, a fence comment only when it is a command', () => {
    const text = [
        'Use it to make something configurable; run `make check`.',
        '```bash',
        'pnpm gen:resource <name>   # make gen-resource ARGS="<name>"',
        'node x.mjs                 # make sure it runs',
        '```',
        '```ts',
        'const make = `make nothing`',
        '```',
    ].join('\n')
    assert.deepEqual(commandTextsOf(text), [
        { text: 'make check', line: 1 },
        { text: 'pnpm gen:resource <name>  ', line: 3 },
        { text: 'make gen-resource ARGS="<name>"', line: 3 },
        { text: 'node x.mjs                ', line: 4 },
    ])
})

test('make targets and pnpm scripts of a command', () => {
    assert.deepEqual(commandsOf('make db-create db-migrate'), [
        { tool: 'make', name: 'db-create' },
        { tool: 'make', name: 'db-migrate' },
    ])
    assert.deepEqual(commandsOf('make test PKG=backend'), [{ tool: 'make', name: 'test' }])
    assert.deepEqual(commandsOf('make -n check'), [{ tool: 'make', name: 'check' }])
    assert.deepEqual(commandsOf('make <target>'), [])
    assert.deepEqual(commandsOf('make services-up ARGS="redis s3 mailpit"'), [
        { tool: 'make', name: 'services-up' },
    ])
    assert.deepEqual(commandsOf('make init: install, build-shared, make check'), [
        { tool: 'make', name: 'init' },
    ])
    assert.deepEqual(commandsOf('pnpm docs:build && pnpm docs:verify'), [
        { tool: 'pnpm', name: 'docs:build', pkg: { kind: 'root' } },
        { tool: 'pnpm', name: 'docs:verify', pkg: { kind: 'root' } },
    ])
    assert.deepEqual(commandsOf('pnpm --filter frontend test:e2e'), [
        { tool: 'pnpm', name: 'test:e2e', pkg: { kind: 'name', value: 'frontend' } },
    ])
    assert.deepEqual(commandsOf('pnpm -C packages/backend run db:seed'), [
        { tool: 'pnpm', name: 'db:seed', pkg: { kind: 'dir', value: 'packages/backend' } },
    ])
    for (const command of [
        'pnpm install',
        'pnpm exec tsc',
        'pnpm -r test',
        "pnpm --filter '!backend' test",
        'pnpm <script>',
    ]) {
        assert.deepEqual(commandsOf(command), [], command)
    }
})

test('Makefile targets, not variables or special targets', () => {
    const makefile = 'PNPM := pnpm\nX ?= 1\n.PHONY: a\na b: ## two\n\t$(PNPM) x\nc:\n'
    assert.deepEqual([...makeTargetsOf(makefile)], ['a', 'b', 'c'])
})

test('sidebar group ids of the config and of a skill', () => {
    const config = `const sidebarGroups = (s) => [\n    { id: 'guide', roots: [] },\n    {\n        id: 'reference',\n    },\n]\nconst other = { id: 'x' }\n`
    assert.deepEqual(sidebarGroupIdsOf(config), ['guide', 'reference'])
    assert.equal(sidebarGroupIdsOf('export default {}'), null)
    assert.deepEqual(
        listedSidebarGroupsOf('a\n`group` is an `id` of `sidebarGroups` (`guide`,\n`reference`)'),
        [{ ids: ['guide', 'reference'], line: 2 }],
    )
})

const MAKEFILE = 'check: ## all\n\tpnpm check\n'
const ROOT_PACKAGE = JSON.stringify({ name: 'root', scripts: { 'docs:build': 'x' } })
const FRONTEND_PACKAGE = JSON.stringify({ name: 'frontend', scripts: { 'test:e2e': 'x' } })
const CONFIG = "const sidebarGroups = () => [\n    { id: 'guide' },\n    { id: 'reference' },\n]\n"

test('a tree whose skills run existing targets and scripts and list the groups passes', () => {
    withTree(
        {
            Makefile: MAKEFILE,
            'package.json': ROOT_PACKAGE,
            'packages/frontend/package.json': FRONTEND_PACKAGE,
            'documentation/.vitepress/config.ts': CONFIG,
            '.claude/skills/demo/SKILL.md': `${SKILL}\n\`make check\`, \`pnpm docs:build\`, \`pnpm --filter frontend test:e2e\`, \`sidebarGroups\` (\`guide\`, \`reference\`).\n`,
        },
        (root) => assert.deepEqual(verifySkills(root), []),
    )
})

test('a missing target, script, package and a stale group list are reported', () => {
    withTree(
        {
            Makefile: MAKEFILE,
            'package.json': ROOT_PACKAGE,
            'packages/frontend/package.json': FRONTEND_PACKAGE,
            'documentation/.vitepress/config.ts': CONFIG,
            '.claude/skills/demo/SKILL.md': `${SKILL}\n\`make db-gen\`\n\`pnpm docs:old\`\n\`pnpm --filter frontend e2e\`\n\`pnpm --filter gone test\`\n\`sidebarGroups\` (\`guide\`)\n`,
            '.claude/skills/demo/references/r.md': '```bash\nmake check-all\n```\n',
        },
        (root) =>
            assert.deepEqual(verifySkills(root), [
                '.claude/skills/demo/SKILL.md:9: make db-gen: no target db-gen in the Makefile',
                '.claude/skills/demo/SKILL.md:10: pnpm docs:old: no script docs:old in package.json',
                '.claude/skills/demo/SKILL.md:11: pnpm --filter frontend e2e: no script e2e in packages/frontend/package.json',
                '.claude/skills/demo/SKILL.md:12: pnpm --filter gone test: no such package',
                '.claude/skills/demo/SKILL.md:13: sidebarGroups lists guide; documentation/.vitepress/config.ts has guide, reference',
                '.claude/skills/demo/references/r.md:2: make check-all: no target check-all in the Makefile',
            ]),
    )
})

test('no skills folder, nothing to check', () => {
    withTree({ 'scripts/gen.mjs': '' }, (root) => assert.deepEqual(verifySkills(root), []))
})
