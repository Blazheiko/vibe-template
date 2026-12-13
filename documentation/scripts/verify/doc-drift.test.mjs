import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

import { isGeneratedProject } from './code-links.mjs'
import {
    backendTreeDocDrift,
    brokenDocAliasImports,
    makefileDocDrift,
    scriptsDocDrift,
    sharedExportsDocDrift,
} from './doc-drift.mjs'

const REPOSITORY_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..')

const fixtures = []
after(() => {
    for (const dir of fixtures) rmSync(dir, { recursive: true, force: true })
})

const fixture = (files) => {
    const root = mkdtempSync(join(tmpdir(), 'doc-drift-'))
    fixtures.push(root)
    for (const [relPath, content] of Object.entries(files)) {
        const abs = join(root, relPath)
        mkdirSync(dirname(abs), { recursive: true })
        writeFileSync(abs, content)
    }
    return root
}

describe('documentation drift checks', () => {
    it('reports Makefile targets missing from make.md', () => {
        const root = fixture({
            Makefile: 'setup: ## first run\n\t@true\nmfa-keys: ## rotate keys\n\t@true\n',
            'documentation/reference/make.md': '| `setup` | first run |\n',
        })
        assert.deepEqual(makefileDocDrift(root, 'documentation/reference/make.md'), [
            'documentation/reference/make.md: missing Makefile target "mfa-keys"',
        ])
    })

    it('reports missing and stale scripts in scripts.md sections', () => {
        const root = fixture({
            'package.json': JSON.stringify({ scripts: { build: 'a', lint: 'b' } }),
            'documentation/reference/scripts.md': [
                '## Root',
                '| Script | Command | Desc |',
                '| --- | --- | --- |',
                '| `build` | `a` | builds |',
                '| `removed` | `x` | gone |',
            ].join('\n'),
        })
        assert.deepEqual(
            scriptsDocDrift(root, 'documentation/reference/scripts.md', [['Root', 'package.json']]),
            [
                'documentation/reference/scripts.md [Root]: missing script "lint" from package.json',
                'documentation/reference/scripts.md [Root]: stale script "removed" not in package.json',
            ],
        )
    })

    it('reports undocumented non-wildcard exports in shared/index.md', () => {
        const root = fixture({
            'packages/shared/package.json': JSON.stringify({
                exports: {
                    '.': './dist/index.js',
                    './access': './dist/access/index.js',
                    './mfa': './dist/mfa/index.js',
                    './features/*/contract': './dist/features/*/contract.js',
                },
            }),
            'documentation/shared/index.md': 'Subpaths: `./access`.\n',
        })
        assert.deepEqual(sharedExportsDocDrift(root, 'documentation/shared/index.md'), [
            'documentation/shared/index.md: missing shared export "./mfa"',
        ])
    })

    it('reports missing and stale directories in the backend/index.md tree', () => {
        const root = fixture({
            'packages/backend/src/app/features/x.ts': '',
            'packages/backend/src/app/http/x.ts': '',
            'packages/backend/src/vendor/start/x.ts': '',
            'packages/backend/src/vendor/routing/x.ts': '',
            'packages/backend/src/config/x.ts': '',
            'documentation/backend/index.md': [
                '```text',
                'packages/backend/src/',
                '├── index.ts',
                '├── app/',
                '│   ├── features/',
                '│   └── routes/',
                '├── vendor/',
                '│   └── start/',
                '└── gone/',
                '```',
            ].join('\n'),
        })
        assert.deepEqual(backendTreeDocDrift(root, 'documentation/backend/index.md'), [
            'documentation/backend/index.md: missing directory "src/config/" in tree',
            'documentation/backend/index.md: stale directory "src/gone/" in tree',
            'documentation/backend/index.md: missing directory "src/app/http/" in tree',
            'documentation/backend/index.md: stale directory "src/app/routes/" in tree',
            'documentation/backend/index.md: missing directory "src/vendor/routing/" in tree',
        ])
    })

    it('reports broken #alias imports in fenced code blocks and ignores placeholders', () => {
        const root = fixture({
            'packages/backend/src/vendor/scheduler/job.ts': '',
            'documentation/backend/example.md': [
                '```ts',
                "import { defineJob } from '#vendor/scheduler/job.js'",
                "import { old } from '#app/services/gone.js'",
                "import { example } from '#app/shared/example/example-service.js'",
                '```',
            ].join('\n'),
        })
        assert.deepEqual(brokenDocAliasImports(root), [
            'documentation/backend/example.md:3 broken alias import "#app/services/gone.js"',
        ])
    })
})

const UK_SCRIPT_SECTIONS = [
    ['Корінь', 'package.json'],
    ['backend', 'packages/backend/package.json'],
    ['frontend', 'packages/frontend/package.json'],
    ['shared', 'packages/shared/package.json'],
    ['landing', 'packages/landing/package.json'],
    ['documentation', 'documentation/package.json'],
]

const EN_SCRIPT_SECTIONS = [
    ['Root', 'package.json'],
    ['backend', 'packages/backend/package.json'],
    ['frontend', 'packages/frontend/package.json'],
    ['shared', 'packages/shared/package.json'],
    ['landing', 'packages/landing/package.json'],
    ['documentation', 'documentation/package.json'],
]

describe('documentation drift in this repository', () => {
    const skip = isGeneratedProject(REPOSITORY_ROOT)
        ? 'generated project: template reference docs are checked in the template'
        : false

    it('Makefile targets are documented in both locales', { skip }, () => {
        assert.deepEqual(makefileDocDrift(REPOSITORY_ROOT, 'documentation/reference/make.md'), [])
        assert.deepEqual(
            makefileDocDrift(REPOSITORY_ROOT, 'documentation/en/reference/make.md'),
            [],
        )
    })

    it('package.json scripts match reference/scripts.md in both locales', { skip }, () => {
        assert.deepEqual(
            scriptsDocDrift(
                REPOSITORY_ROOT,
                'documentation/reference/scripts.md',
                UK_SCRIPT_SECTIONS,
            ),
            [],
        )
        assert.deepEqual(
            scriptsDocDrift(
                REPOSITORY_ROOT,
                'documentation/en/reference/scripts.md',
                EN_SCRIPT_SECTIONS,
            ),
            [],
        )
    })

    it('packages/shared exports are documented in both locales', { skip }, () => {
        assert.deepEqual(
            sharedExportsDocDrift(REPOSITORY_ROOT, 'documentation/shared/index.md'),
            [],
        )
        assert.deepEqual(
            sharedExportsDocDrift(REPOSITORY_ROOT, 'documentation/en/shared/index.md'),
            [],
        )
    })

    it(
        'backend/index.md directory tree matches packages/backend/src in both locales',
        { skip },
        () => {
            assert.deepEqual(
                backendTreeDocDrift(REPOSITORY_ROOT, 'documentation/backend/index.md'),
                [],
            )
            assert.deepEqual(
                backendTreeDocDrift(REPOSITORY_ROOT, 'documentation/en/backend/index.md'),
                [],
            )
        },
    )

    it('every #alias import in documentation code blocks resolves to a file', { skip }, () => {
        assert.deepEqual(brokenDocAliasImports(REPOSITORY_ROOT), [])
    })
})
