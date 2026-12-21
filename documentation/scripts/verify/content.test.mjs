import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

import {
    blockNamesOf,
    docPages,
    includesOf,
    pathOf,
    planLinesOf,
    regionProblem,
    resolveExport,
    verifyContent,
} from './content.mjs'
import { isGeneratedProject } from './code-links.mjs'
import { snippetMismatch, snippetsOf } from './snippets.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPOSITORY_ROOT = join(HERE, '../../..')
const REPO = 'https://github.com/acme/template'

const fixtures = []
after(() => {
    for (const dir of fixtures) rmSync(dir, { recursive: true, force: true })
})

/** A repository with a Makefile, packages and sources, plus `files`: { path: content }. */
const fixture = (files) => {
    const root = mkdtempSync(join(tmpdir(), 'docs-content-'))
    fixtures.push(root)
    const base = {
        Makefile: 'check: ## All checks\n\tpnpm check\n\ndev: ## Dev servers\n\tpnpm dev\n',
        'package.json': JSON.stringify({ name: 'root', scripts: { check: 'x', dev: 'x' } }),
        'packages/backend/package.json': JSON.stringify({
            name: 'backend',
            scripts: { test: 'vitest', 'db:migrate': 'drizzle-kit migrate' },
        }),
        'documentation/package.json': JSON.stringify({
            name: 'documentation',
            scripts: { 'docs:build': 'vitepress build' },
        }),
        'packages/backend/src/app/features/auth/routes.ts': 'export {}\n',
        'packages/shared/src/contracts/ws.ts':
            '// #region envelope\nexport {}\n// #endregion envelope\n',
    }
    for (const [path, content] of Object.entries({ ...base, ...files })) {
        mkdirSync(dirname(join(root, path)), { recursive: true })
        writeFileSync(join(root, path), content)
    }
    return root
}

/** The problems of a fixture with one page (`documentation/guide/page.md`) holding `markdown`. */
const problemsOf = (markdown, files = {}) =>
    verifyContent(fixture({ 'documentation/guide/page.md': markdown, ...files }), {
        repository: REPO,
    })

describe('the content check on a fixture page', () => {
    it('passes a page whose names all exist', () => {
        const page = [
            '# Page',
            '',
            'Run `make check`, then `pnpm dev` and `pnpm --filter backend test`.',
            '',
            '```bash',
            'make dev',
            'pnpm --filter documentation docs:build',
            'pnpm install && pnpm exec vitest',
            '```',
            '',
            'Routes: `packages/backend/src/app/features/auth/routes.ts`, `features/auth/routes.ts`,',
            '`#app/features/auth/routes.js`, `shared/src/contracts/ws.ts`.',
            '',
            '<!--@include: ../../packages/shared/src/contracts/ws.ts#envelope-->',
            '',
            `[routes](${REPO}/blob/main/packages/backend/src/app/features/auth/routes.ts),`,
            `[auth](${REPO}/tree/main/packages/backend/src/app/features/auth).`,
        ].join('\n')
        assert.deepEqual(problemsOf(page), [])
    })

    it('fails on a make target the Makefile does not define, with file and line', () => {
        assert.deepEqual(problemsOf('# Page\n\nRun `make chek`.\n'), [
            'documentation/guide/page.md:3 — make chek: no target chek in the Makefile',
        ])
        assert.deepEqual(problemsOf('# Page\n\n```sh\nmake dev deploy\n```\n'), [
            'documentation/guide/page.md:4 — make deploy: no target deploy in the Makefile',
        ])
    })

    it('reads a quoted make argument as one word', () => {
        assert.deepEqual(problemsOf('# Page\n\n`make dev ARGS="redis s3"`\n'), [])
    })

    it('fails on a pnpm script missing from the package it names', () => {
        assert.deepEqual(problemsOf('# Page\n\n`pnpm --filter backend lint`\n'), [
            'documentation/guide/page.md:3 — pnpm --filter backend lint: no script lint in packages/backend/package.json',
        ])
        assert.deepEqual(problemsOf('# Page\n\n`pnpm run deploy`\n'), [
            'documentation/guide/page.md:3 — pnpm deploy: no script deploy in package.json or a workspace package',
        ])
    })

    it('passes a bare pnpm script of a workspace package and pnpm built-ins', () => {
        assert.deepEqual(problemsOf('# Page\n\nIn the container: `pnpm db:migrate`.\n'), [])
        assert.deepEqual(problemsOf('# Page\n\n`pnpm add -D x`, `pnpm dlx y`, `pnpm why z`\n'), [])
    })

    it('fails on a repository path in backticks that does not exist', () => {
        assert.deepEqual(problemsOf('# Page\n\nSee `features/auth/route.ts`.\n'), [
            'documentation/guide/page.md:3 — `features/auth/route.ts` does not exist',
        ])
        assert.deepEqual(problemsOf('# Page\n\n`shared/contracts/ws.ts`\n'), [
            'documentation/guide/page.md:3 — `shared/contracts/ws.ts` does not exist',
        ])
    })

    it('checks dot-folder paths and paths with an anchor', () => {
        assert.deepEqual(
            problemsOf('# Page\n\n`.github/workflows/nosuch.yml`, `docs/nosuch.md#section`\n'),
            [
                'documentation/guide/page.md:3 — `.github/workflows/nosuch.yml` does not exist',
                'documentation/guide/page.md:3 — `docs/nosuch.md#section` does not exist',
            ],
        )
    })

    it('fails on a make target followed by a closing bracket or a mark', () => {
        assert.deepEqual(problemsOf('# Page\n\n(run `make nope)` or `make chek!`)\n'), [
            'documentation/guide/page.md:3 — make nope: no target nope in the Makefile',
            'documentation/guide/page.md:3 — make chek: no target chek in the Makefile',
        ])
    })

    it('leaves placeholders, build output, plan blocks and tutorial files alone', () => {
        const page = [
            '# Page',
            '',
            '`features/<name>/routes.ts`, `features/…/routes.ts`, `src/**/*.spec.ts`,',
            '`features/NAME/routes.ts`, `feature-state/feat-XXX/progress.md`, `./local.ts`,',
            '`packages/backend/dist/openapi.json`, `https://x.dev/a.json`, `/guide/page.md`.',
            'Tutorial: `packages/backend/src/app/features/hello/routes.ts`, `features/notes/note-service.ts`.',
            '',
            '::: warning Plan',
            'Later: `app/http/types.ts` and `make release`.',
            ':::',
        ].join('\n')
        assert.deepEqual(problemsOf(page), [])
        assert.equal(pathOf('features/hello/routes.ts'), null)
        assert.equal(pathOf('AGENTS.md'), null, 'a path holds a /')
        assert.equal(pathOf('docs/agents/README.md'), 'docs/agents/README.md')
        assert.equal(pathOf('src/x.ts:42'), 'src/x.ts')
    })

    it('fails on an include whose region markers are missing in the source', () => {
        const page =
            '# Page\n\n<!--@include: ../../packages/shared/src/contracts/ws.ts#missing-->\n'
        assert.deepEqual(problemsOf(page), [
            'documentation/guide/page.md:3 — @include ../../packages/shared/src/contracts/ws.ts#missing: no #region missing in packages/shared/src/contracts/ws.ts',
        ])
        const unclosed = problemsOf('# Page\n\n<!--@include: ../../src/a.ts#open-->\n', {
            'src/a.ts': '// #region open\nexport {}\n',
        })
        assert.deepEqual(unclosed, [
            'documentation/guide/page.md:3 — @include ../../src/a.ts#open: #region open has no #endregion open in src/a.ts',
        ])
    })

    it('fails on an include whose file does not exist, not on the syntax named in code', () => {
        assert.deepEqual(problemsOf('# Page\n\n<!--@include: ../parts/gone.md-->\n'), [
            'documentation/guide/page.md:3 — @include ../parts/gone.md: documentation/parts/gone.md does not exist',
        ])
        assert.deepEqual(problemsOf('# Page\n\nUse `<!--@include: file#region-->`.\n'), [])
    })

    it('fails on a GitHub link to a path that does not exist', () => {
        assert.deepEqual(problemsOf(`# Page\n\n[x](${REPO}/blob/main/src/gone.ts)\n`), [
            `documentation/guide/page.md:3 — link ${REPO}/blob/main/src/gone.ts names no path`,
        ])
    })

    it('reads both locales and skips the site build, dependencies and scripts', () => {
        const root = fixture({
            'documentation/index.md': '# A\n',
            'documentation/en/index.md': '# A\n',
            'documentation/.vitepress/dist/x.md': '`make gone`\n',
            'documentation/node_modules/p/README.md': '`make gone`\n',
            'documentation/scripts/notes.md': '`make gone`\n',
        })
        assert.deepEqual(docPages(root), ['documentation/en/index.md', 'documentation/index.md'])
        assert.deepEqual(verifyContent(root, { repository: REPO }), [])
    })

    it('checks only the includes in a project made from the template', () => {
        const root = fixture({
            '.template.json': '{}',
            'documentation/guide/page.md':
                '# Page\n\n`make new-project`, `scripts/new-project.mjs`\n\n<!--@include: ../../packages/shared/src/contracts/ws.ts#gone-->\n',
        })
        assert.deepEqual(verifyContent(root, { repository: REPO }), [
            'documentation/guide/page.md:5 — @include ../../packages/shared/src/contracts/ws.ts#gone: no #region gone in packages/shared/src/contracts/ws.ts',
        ])
    })

    it('makes docs:verify fail with the file:line lines of a broken page', () => {
        const root = fixture({ 'documentation/guide/page.md': '# Page\n\n`make chek`\n' })
        const verify = join(root, 'documentation/scripts/verify')
        mkdirSync(verify, { recursive: true })
        mkdirSync(join(root, 'scripts'), { recursive: true })
        const copy = (from, to) => writeFileSync(join(root, to), readFileSync(from, 'utf8'))
        copy(join(HERE, 'content.mjs'), 'documentation/scripts/verify/content.mjs')
        copy(join(HERE, 'code-links.mjs'), 'documentation/scripts/verify/code-links.mjs')
        copy(join(HERE, 'snippets.mjs'), 'documentation/scripts/verify/snippets.mjs')
        copy(join(HERE, '../verify-content.mjs'), 'documentation/scripts/verify-content.mjs')
        copy(join(REPOSITORY_ROOT, 'scripts/verify-skills.mjs'), 'scripts/verify-skills.mjs')
        writeFileSync(
            join(root, 'scripts/new-project.mjs'),
            `export const TEMPLATE_REPOSITORY = '${REPO}'\n`,
        )
        const run = spawnSync(process.execPath, ['documentation/scripts/verify-content.mjs'], {
            cwd: root,
            encoding: 'utf8',
        })
        assert.equal(run.status, 1, run.stdout + run.stderr)
        assert.match(
            run.stderr,
            /documentation\/guide\/page\.md:3 — make chek: no target chek in the Makefile/,
        )
    })
})

describe('the content check on code blocks', () => {
    const SHARED = {
        'packages/shared/package.json': JSON.stringify({
            name: 'shared',
            exports: {
                '.': { 'shared-source': './src/index.ts', import: './dist/index.js' },
                './schemas': { 'shared-source': './src/schemas/index.ts' },
                './features/*/contract': { 'shared-source': './src/features/*/contract.ts' },
                './errors': { import: './dist/errors/index.js' },
            },
        }),
        'packages/shared/src/index.ts': 'export {}\n',
        'packages/shared/src/schemas/index.ts': 'export {}\n',
        'packages/shared/src/features/auth/contract.ts': 'export {}\n',
        'packages/backend/src/vendor/types/types.d.ts': 'export {}\n',
    }
    const page = (...lines) => ['# Page', '', ...lines].join('\n')
    const check = (markdown) => problemsOf(markdown, SHARED)

    it('passes imports, heading paths and shell words that exist', () => {
        const markdown = page(
            '```ts [packages/backend/src/app/features/auth/routes.ts]',
            '// app/features/auth/routes.ts',
            "import { routes } from '#app/features/auth/routes.js'",
            "import type { HttpContext } from '#vendor/types/types.js'",
            "import { x } from 'shared'",
            "import { y } from 'shared/schemas'",
            "import { authContracts } from 'shared/features/auth/contract'",
            "import { z } from 'shared/errors'",
            "import { ref } from 'vue'",
            "import { a } from '@vue/shared'",
            "import { b } from './local.ts'",
            "const lazy = () => import('#app/features/auth/routes.js')",
            '```',
            '```bash',
            'cat packages/backend/src/app/features/auth/routes.ts',
            '```',
        )
        assert.deepEqual(check(markdown), [])
    })

    it('fails on a missing alias import, with its line', () => {
        assert.deepEqual(
            check(page('```ts', "import { r } from '#app/features/auth/route.js'", '```')),
            ['documentation/guide/page.md:4 — `#app/features/auth/route.js` does not exist'],
        )
        assert.deepEqual(check(page('```vue', "import X from '#app/nosuch'", '```')), [
            'documentation/guide/page.md:4 — `#app/nosuch` does not exist',
        ])
    })

    it('fails on a workspace subpath that is no export, or whose file is missing', () => {
        assert.deepEqual(check(page('```ts', "import { s } from 'shared/nosuch'", '```')), [
            'documentation/guide/page.md:4 — `shared/nosuch`: no export ./nosuch in packages/shared/package.json',
        ])
        assert.deepEqual(
            check(page('```ts', "import { c } from 'shared/features/billing/contract'", '```')),
            [
                'documentation/guide/page.md:4 — `shared/features/billing/contract`: packages/shared/src/features/billing/contract.ts does not exist',
            ],
        )
    })

    it('fails on a missing path in a heading comment, a block title or a shell line', () => {
        assert.deepEqual(
            check(
                page(
                    '```ts',
                    '// app/features/auth/nosuch.ts (fragment)',
                    '```',
                    '```yaml [docker/nosuch.yml]',
                    '```',
                    '```sh',
                    'cp packages/backend/.env.nosuch.json packages/x.json',
                    '```',
                ),
            ),
            [
                'documentation/guide/page.md:4 — `app/features/auth/nosuch.ts` does not exist',
                'documentation/guide/page.md:6 — `docker/nosuch.yml` does not exist',
                'documentation/guide/page.md:9 — `packages/backend/.env.nosuch.json` does not exist',
                'documentation/guide/page.md:9 — `packages/x.json` does not exist',
            ],
        )
    })

    it('reads only the first line of a block as its heading comment', () => {
        assert.deepEqual(
            check(page('```ts', 'const a = 1', '// app/features/auth/nosuch.ts', '```')),
            [],
        )
    })

    it('skips tutorial files, placeholders and plan blocks', () => {
        const markdown = page(
            '```ts',
            '// packages/backend/src/app/features/notes/notes-service.ts',
            "import { n } from 'shared/features/notes/contract'",
            "import { m } from '#app/features/<name>/routes.js'",
            '```',
            '::: warning План',
            '```ts',
            "import { k } from '#app/nosuch.js'",
            '```',
            ':::',
        )
        assert.deepEqual(check(markdown), [])
    })
})

describe('the content check on snippet markers', () => {
    const WS = 'packages/backend/src/app/features/support/support-ws-controller.ts'
    const HTTP = 'packages/backend/src/app/features/support/support-controller.ts'
    const SOURCES = {
        [WS]: [
            'export default {',
            '    chat: async (context) => {',
            '        const admission = await supportService.admitChat(userId, payload.message)',
            '        if (Result.isError(admission)) return mapWsControllerError(context, admission.error)',
            '',
            '        void supportService.runChat(admission.value, userId)',
            "        return { status: 'ok' }",
            '    },',
            '}',
        ].join('\n'),
        [HTTP]: [
            'export default {',
            '    getChatHistory: async (context, userId) => {',
            '        const result = await supportService.getChatHistory(userId, { cursor, limit })',
            '        return respond(context, result)',
            '    },',
            '}',
        ].join('\n'),
    }
    const check = (...lines) => problemsOf(['# Page', '', ...lines].join('\n'), SOURCES)

    it('passes a copy whose lines are in the file in order, indentation and blank lines aside', () => {
        assert.deepEqual(
            check(
                `<!-- snippet: ${WS} -->`,
                '```ts',
                '// features/support/support-ws-controller.ts',
                'const admission = await supportService.admitChat(userId, payload.message)',
                '// …',
                '',
                '  void supportService.runChat(admission.value, userId)',
                "return { status: 'ok' }",
                '```',
            ),
            [],
        )
    })

    it('reads a … inside a line as any text', () => {
        assert.deepEqual(
            check(`<!-- snippet: ${WS} -->`, '```ts', 'void supportService.runChat(…)', '```'),
            [],
        )
    })

    it('fails on a line the file does not hold, with its line', () => {
        assert.deepEqual(
            check(
                `<!-- snippet: ${WS} -->`,
                '```ts',
                'const admission = await supportService.admitChat(userId, payload.text)',
                '```',
            ),
            [
                `documentation/guide/page.md:5 — snippet ${WS}: \`const admission = await supportService.admitChat(userId, payload.text)\` is not in the file`,
            ],
        )
    })

    it('fails on lines out of order', () => {
        assert.deepEqual(
            check(
                `<!-- snippet: ${WS} -->`,
                '```ts',
                'void supportService.runChat(admission.value, userId)',
                'const admission = await supportService.admitChat(userId, payload.message)',
                '```',
            ),
            [
                `documentation/guide/page.md:6 — snippet ${WS}: \`const admission = await supportService.admitChat(userId, payload.message)\` is out of order`,
            ],
        )
    })

    it('fails on a block that shows two files under one marker', () => {
        assert.deepEqual(
            check(
                `<!-- snippet: ${WS} -->`,
                '```ts',
                'const admission = await supportService.admitChat(userId, payload.message)',
                'const result = await supportService.getChatHistory(userId, { cursor, limit })',
                '```',
            ),
            [
                `documentation/guide/page.md:6 — snippet ${WS}: \`const result = await supportService.getChatHistory(userId, { cursor, limit })\` is not in the file`,
            ],
        )
        assert.deepEqual(
            check(
                `<!-- snippet: ${WS} -->`,
                '```ts',
                'const admission = await supportService.admitChat(userId, payload.message)',
                '```',
                '',
                `<!-- snippet: ${HTTP} -->`,
                '```ts',
                'const result = await supportService.getChatHistory(userId, { cursor, limit })',
                '```',
            ),
            [],
        )
    })

    it('fails on a comment written for the page; a comment naming another file is no heading', () => {
        assert.deepEqual(
            check(`<!-- snippet: ${WS} -->`, '```ts', '// WebSocket: a new message', '```'),
            [
                `documentation/guide/page.md:5 — snippet ${WS}: \`// WebSocket: a new message\` is not in the file`,
            ],
        )
        assert.deepEqual(
            check(
                `<!-- snippet: ${WS} -->`,
                '```ts',
                '// features/support/support-controller.ts',
                '```',
            ),
            [
                `documentation/guide/page.md:5 — snippet ${WS}: \`// features/support/support-controller.ts\` is not in the file`,
            ],
        )
    })

    it('fails on a missing file and on a marker without a block', () => {
        assert.deepEqual(check('<!-- snippet: packages/nosuch.ts -->', '```ts', 'x', '```'), [
            'documentation/guide/page.md:3 — snippet packages/nosuch.ts: no such file (a path from the repository root)',
        ])
        assert.deepEqual(check(`<!-- snippet: ${WS} -->`, 'Text.', '```ts', 'x', '```'), [
            `documentation/guide/page.md:3 — snippet ${WS}: no code block below the marker`,
        ])
        assert.deepEqual(
            check(`<!-- snippet: ${WS} -->`, '', '```ts', "return { status: 'ok' }", '```'),
            [],
        )
    })

    it('skips a marker inside a plan block', () => {
        assert.deepEqual(
            check(
                '::: warning План',
                '<!-- snippet: packages/nosuch.ts -->',
                '```ts',
                'x',
                '```',
                ':::',
            ),
            [],
        )
    })
})

describe('the parts of the content check', () => {
    it('finds the includes of a page with their region and line', () => {
        assert.deepEqual(
            includesOf('a\n<!--@include: ./x.ts#part{2,4}-->\n<!-- @include: @/y.md -->'),
            [
                { raw: './x.ts#part{2,4}', file: './x.ts', region: 'part', line: 2 },
                { raw: '@/y.md', file: '@/y.md', region: null, line: 3 },
            ],
        )
    })

    it('finds a region as VitePress does', () => {
        assert.equal(regionProblem(['// #region a', 'x', '// #endregion a'], 'a'), null)
        assert.equal(regionProblem(['<!-- #region a -->', '<!-- #endregion a -->'], 'a'), null)
        assert.equal(regionProblem(['// #region ab', '// #endregion ab'], 'a'), 'no #region a')
        assert.equal(
            regionProblem(['// #region a', '/* #endregion a */'], 'a'),
            '#region a has no #endregion a',
        )
    })

    it('names what the blocks of a page hold', () => {
        const text = [
            '```ts',
            '// a/b.ts',
            "import x from 'y'",
            '```',
            '```json',
            '// c/d.json',
            '{ "import": "./e.ts" }',
            '```',
            '```bash',
            'node "f/g.mjs",',
            '```',
        ].join('\n')
        assert.deepEqual(blockNamesOf(text), [
            { kind: 'path', text: 'a/b.ts', line: 2 },
            { kind: 'specifier', text: 'y', line: 3 },
            { kind: 'path', text: 'c/d.json', line: 6 },
            { kind: 'path', text: 'node', line: 10 },
            { kind: 'path', text: 'f/g.mjs', line: 10 },
        ])
    })

    it('resolves an exports subpath, wildcard keys and conditions included', () => {
        const exportsField = {
            '.': { 'shared-source': './src/index.ts', import: './dist/index.js' },
            './features/*/schemas': { 'shared-source': './src/features/*/schemas.ts' },
            './plain': './src/plain.ts',
            './types-only': { types: './dist/x.d.ts' },
        }
        assert.equal(resolveExport(exportsField, '.'), './src/index.ts')
        assert.equal(
            resolveExport(exportsField, './features/notes/schemas'),
            './src/features/notes/schemas.ts',
        )
        assert.equal(resolveExport(exportsField, './plain'), './src/plain.ts')
        assert.equal(resolveExport(exportsField, './types-only'), null)
        assert.equal(resolveExport(exportsField, './nosuch'), undefined)
        assert.equal(resolveExport('./index.js', '.'), './index.js')
        assert.equal(resolveExport({ import: './i.js' }, '.'), './i.js')
    })

    it('finds the snippet markers with the block below them', () => {
        const text = 'a\n<!-- snippet: x/y.ts -->\n\n```ts\nz\n```\n<!--snippet:  w.ts  -->\ntext'
        const [first, second] = snippetsOf(text)
        assert.deepEqual([first.path, first.line, first.block?.start], ['x/y.ts', 2, 4])
        assert.deepEqual([second.path, second.line, second.block], ['w.ts', 7, null])
    })

    it('skips elision lines and the heading comment naming the file', () => {
        const block = {
            lines: ['// a/b.ts', 'one', '…', '/* … */', '# ...', 'three'].map((text, index) => ({
                text,
                line: index + 1,
            })),
        }
        assert.equal(snippetMismatch(block, 'one\ntwo\nthree', 'src/a/b.ts'), null)
        assert.deepEqual(snippetMismatch(block, 'one\ntwo\nthree', 'src/c.ts'), {
            text: '// a/b.ts',
            line: 1,
        })
    })

    it('knows the lines of the plan blocks in both locales', () => {
        const text =
            'a\n::: warning План\nb\n::: details x\nc\n:::\nd\n:::\ne\n::: warning Plan\nf\n:::'
        assert.deepEqual([...planLinesOf(text)], [3, 4, 5, 6, 7, 8, 11, 12])
    })
})

// The documentation of this repository passes the check: `pnpm docs:verify` runs it too, this
// test keeps `make check` red when a page breaks.
describe('the content of this repository', () => {
    it('every page names existing targets, scripts, paths, regions and links', async () => {
        const repository = isGeneratedProject(REPOSITORY_ROOT)
            ? undefined
            : (await import('../../../scripts/new-project.mjs')).TEMPLATE_REPOSITORY
        assert.deepEqual(verifyContent(REPOSITORY_ROOT, { repository }), [])
    })
})
