import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

import { brokenCodeLinks, codeLinksOf, isGeneratedProject, linkSources } from './code-links.mjs'

const REPOSITORY_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const REPO = 'https://github.com/acme/template'

const fixtures = []
after(() => {
    for (const dir of fixtures) rmSync(dir, { recursive: true, force: true })
})

/** A repository tree in a temporary directory: { relative path: content }. */
const fixture = (files) => {
    const root = mkdtempSync(join(tmpdir(), 'code-links-'))
    fixtures.push(root)
    for (const [path, content] of Object.entries(files)) {
        mkdirSync(dirname(join(root, path)), { recursive: true })
        writeFileSync(join(root, path), content)
    }
    return root
}

describe('code links of the documentation', () => {
    it('reads blob and tree links, drops the anchor and the query, decodes the path', () => {
        const links = codeLinksOf(
            [
                `See [a](${REPO}/blob/main/src/a.ts#L10) and [dir](${REPO}/tree/main/src/dir/).`,
                `Plain <${REPO}/blob/main/README.md?plain=1> and ${REPO}/blob/main/my%20file.md.`,
            ].join('\n'),
            REPO,
        )
        assert.deepEqual(
            links.map(({ kind, path, line }) => [kind, path, line]),
            [
                ['blob', 'src/a.ts', 1],
                ['tree', 'src/dir', 1],
                ['blob', 'README.md', 2],
                ['blob', 'my file.md', 2],
            ],
        )
    })

    it('reports a broken blob and a broken tree link, with file and line', () => {
        const root = fixture({
            'src/a.ts': '',
            'documentation/guide/a.md': [
                '# A',
                `[ok](${REPO}/blob/main/src/a.ts#L1)`,
                `[gone](${REPO}/blob/main/src/nope.ts)`,
                `[gone dir](${REPO}/tree/main/src/nowhere)`,
            ].join('\n'),
        })
        assert.deepEqual(brokenCodeLinks(root, REPO), [
            `documentation/guide/a.md:3 ${REPO}/blob/main/src/nope.ts`,
            `documentation/guide/a.md:4 ${REPO}/tree/main/src/nowhere`,
        ])
    })

    it('ignores other repositories, paths in backticks and placeholders', () => {
        const root = fixture({
            'documentation/guide/a.md': [
                '# A',
                '[playground](https://github.com/acme/api-playground/blob/main/src/x.ts)',
                '[fork](https://github.com/acme/template-fork/blob/main/src/x.ts)',
                '`packages/backend/src/app/features/notes/note-service.ts`',
                '`packages/backend/src/drizzle/migrations/<timestamp>_create_notes/`',
            ].join('\n'),
        })
        assert.deepEqual(brokenCodeLinks(root, REPO), [])
    })

    it('reads the documentation, the ADRs, the backend README and the skills, not the built site', () => {
        const link = `[x](${REPO}/blob/main/nope.ts)\n`
        const root = fixture({
            'documentation/a.md': link,
            'documentation/en/b.md': link,
            'documentation/.vitepress/dist/a.md': link,
            'documentation/.vitepress/cache/a.md': link,
            'docs/adr/0001-x.md': link,
            'docs/plan/p.md': link,
            'packages/backend/README.md': link,
            '.claude/skills/s/SKILL.md': link,
            '.claude/skills/s/references/r.md': link,
        })
        assert.deepEqual(linkSources(root), [
            '.claude/skills/s/SKILL.md',
            '.claude/skills/s/references/r.md',
            'docs/adr/0001-x.md',
            'documentation/a.md',
            'documentation/en/b.md',
            'packages/backend/README.md',
        ])
    })

    it('knows a generated project by its .template.json', () => {
        assert.equal(isGeneratedProject(fixture({ '.template.json': '{}' })), true)
        assert.equal(isGeneratedProject(fixture({ 'README.md': '' })), false)
    })

    it('loads and skips in a generated project, which has no scripts/new-project.mjs', () => {
        const root = fixture({
            '.template.json': '{}',
            'documentation/guide/a.md': `[gone](${REPO}/blob/main/nope.ts)\n`,
        })
        const verify = join(root, 'documentation/scripts/verify')
        mkdirSync(verify, { recursive: true })
        const here = dirname(fileURLToPath(import.meta.url))
        for (const file of ['code-links.mjs', 'code-links.test.mjs']) {
            copyFileSync(join(here, file), join(verify, file))
        }
        const run = spawnSync(
            process.execPath,
            ['--test', '--test-name-pattern=this repository', 'code-links.test.mjs'],
            // NODE_TEST_CONTEXT would make the child report to this runner instead of its stdout.
            {
                cwd: verify,
                encoding: 'utf8',
                env: { ...process.env, NODE_TEST_CONTEXT: undefined },
            },
        )
        assert.equal(run.status, 0, run.stdout + run.stderr)
        assert.match(run.stdout, /skipped 1/)
        assert.match(run.stdout, /generated project/)
    })
})

// The template repository name comes from scripts/new-project.mjs, which a generated project does
// not have (TEMPLATE_ONLY): the skip is decided first and the script imported dynamically after,
// so this file loads in a generated project too.
describe('code links of this repository', () => {
    const generated = isGeneratedProject(REPOSITORY_ROOT)
    it(
        'every GitHub link to the template code names an existing path',
        {
            skip: generated
                ? 'generated project: the links lead into the template and are checked there'
                : false,
        },
        async () => {
            const { TEMPLATE_REPOSITORY } = await import('../../../scripts/new-project.mjs')
            assert.deepEqual(brokenCodeLinks(REPOSITORY_ROOT, TEMPLATE_REPOSITORY), [])
        },
    )
})
