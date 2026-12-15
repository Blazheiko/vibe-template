import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
    chmodSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    statSync,
    writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
    applyRename,
    httpsRepository,
    inPlaceProblem,
    joinMigrationChain,
    newProject,
    newProjectInPlace,
    parseArgs,
    postgresImageFor,
    reconcileEnv,
    removeEnvVariables,
    renameRules,
    setEnv,
    targetProblem,
    TEMPLATE_ONLY,
    templateMentions,
    titleOf,
} from './new-project.mjs'
import { POSTGRES_IMAGES } from './template-project.mjs'

// new-project on this template (its HEAD commit, into a temporary directory, without the lockfile
// step that needs the registry) and its parts on small fixtures.

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const MIGRATIONS = 'packages/backend/src/drizzle/migrations'
const gitStatus = () =>
    execFileSync('git', ['-C', ROOT, 'status', '--porcelain'], { encoding: 'utf8' })

const withTemp = (body) => {
    const dir = mkdtempSync(join(tmpdir(), 'new-project-test-'))
    try {
        body(dir)
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
}

const read = (root, path) => readFileSync(join(root, path), 'utf8')

for (const profile of ['base', 'full']) {
    test(`new-project PROFILE=${profile}: the profile, the record, the names; the template is only read`, () => {
        withTemp((dir) => {
            const before = gitStatus()
            const target = join(dir, 'acme')
            const result = newProject({ name: 'acme', profile, dir: target, lockfile: false })
            assert.equal(gitStatus(), before, 'the template checkout is unchanged')

            const full = profile === 'full'
            assert.deepEqual(
                result.modules,
                full ? ['ai', 'oauth', 'push', 'pwa', 'sentry', 'support', 'themes'] : [],
            )
            const record = JSON.parse(read(target, '.template.json'))
            assert.equal(
                record.template.commit,
                execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
            )
            assert.equal(
                record.template.tree,
                execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD^{tree}'], {
                    encoding: 'utf8',
                }).trim(),
                'the tree of the copy: template:add checks the commit against it',
            )
            assert.match(record.template.repository, /^https:\/\//)
            assert.deepEqual(record.modules, result.modules)
            assert.equal(record.profile, profile)
            assert.equal(record.postgres, 'compose')
            assert.deepEqual(record.project, { name: 'acme', repository: 'your-org/acme' })

            // The module files, the migrations and the manifests follow the profile.
            assert.equal(existsSync(join(target, 'packages/backend/src/app/modules/support')), full)
            assert.equal(
                existsSync(join(target, 'packages/backend/src/database/modules/ai.ts')),
                full,
            )
            const migrations = readdirSync(join(target, MIGRATIONS))
            assert.equal(
                migrations.some((name) => name.endsWith('_support_module')),
                full,
            )
            assert.equal(existsSync(join(target, 'modules/support/module.json')), full)
            // The tools of the template (the nightly profiles run among them) stay behind.
            for (const path of TEMPLATE_ONLY) {
                assert.equal(existsSync(join(ROOT, path)), true, `${path} is in the template`)
                assert.equal(existsSync(join(target, path)), false, `${path} left out`)
            }
            assert.doesNotMatch(read(target, 'Makefile'), /new-project/)
            assert.doesNotMatch(read(target, 'package.json'), /new-project/)

            // The chain: each snapshot's prevIds name the one before it.
            const ids = migrations.map((name) =>
                JSON.parse(read(target, `${MIGRATIONS}/${name}/snapshot.json`)),
            )
            for (let i = 1; i < ids.length; i++)
                assert.deepEqual(ids[i].prevIds, [ids[i - 1].id], migrations[i])

            // POSTGRES_IMAGE and the landing follow the modules.
            const image = full ? 'pgvector/pgvector:1.0.0-pg16-trixie' : 'postgres:16'
            assert.match(
                read(target, 'packages/backend/.env.example'),
                new RegExp(`^POSTGRES_IMAGE=${image}$`, 'm'),
            )
            assert.match(
                read(target, 'packages/backend/.env'),
                new RegExp(`^POSTGRES_IMAGE=${image}$`, 'm'),
            )
            for (const locale of ['en', 'uk', 'pl']) {
                const content = read(target, `packages/landing/src/content/${locale}.ts`)
                assert.equal(/pgvector/.test(content), full, locale)
            }
            assert.equal(/\bopenai\b/.test(read(target, 'packages/backend/package.json')), full)
            assert.equal(
                /^AI_TEXT_DRIVER=/m.test(read(target, 'packages/backend/.env.optional.example')),
                full,
            )

            // The registry is empty, .env has secrets and the project's names.
            assert.deepEqual(JSON.parse(read(target, 'feature_list.json')).features, [])
            assert.deepEqual(
                JSON.parse(read(target, 'docs/history/features-archive.json')).features,
                [],
            )
            const env = read(target, 'packages/backend/.env')
            assert.match(env, /^APP_KEY=\S{20,}$/m)
            assert.match(env, /^MFA_ENCRYPTION_KEYS=k1:\S+$/m)
            assert.match(env, /^QUEUE_PAYLOAD_KEYS=k1:\S+$/m)
            assert.match(env, /^QUEUE_DEDUPE_KEY=\S{43}=$/m)
            assert.match(env, /^APP_NAME=acme$/m)
            assert.match(read(target, 'docker-compose.yml'), /^name: acme$/m)
            assert.match(read(target, 'package.json'), /"name": "acme"/)
            assert.deepEqual(templateMentions(target), [])
            // The attribution stays.
            assert.match(read(target, 'documentation/reference/author.md'), /vibe-template/)

            // A second run into the same directory refuses and changes nothing.
            assert.throws(
                () => newProject({ name: 'acme', profile, dir: target, lockfile: false }),
                /exists and is not an empty directory/,
            )
            assert.equal(gitStatus(), before)
        })
    })
}

/** Runs `body` with `vars` set in process.env (children inherit them), then restores it. */
const withEnv = (vars, body) => {
    const saved = Object.fromEntries(Object.keys(vars).map((key) => [key, process.env[key]]))
    Object.assign(process.env, vars)
    try {
        body()
    } finally {
        for (const [key, value] of Object.entries(saved)) {
            if (value === undefined) Reflect.deleteProperty(process.env, key)
            else process.env[key] = value
        }
    }
}

// The commit needs an identity: a CI runner has none configured.
const GIT_IDENTITY = {
    GIT_AUTHOR_NAME: 't',
    GIT_AUTHOR_EMAIL: 't@example.com',
    GIT_COMMITTER_NAME: 't',
    GIT_COMMITTER_EMAIL: 't@example.com',
}

test('new-project --git: one commit of the whole tree', () => {
    withTemp((dir) => {
        const target = join(dir, 'acme')
        withEnv(GIT_IDENTITY, () =>
            newProject({ name: 'acme', profile: 'base', dir: target, lockfile: false, git: true }),
        )
        const git = (...args) =>
            execFileSync('git', ['-C', target, ...args], { encoding: 'utf8' }).trim()
        assert.equal(git('rev-list', '--count', 'HEAD'), '1')
        assert.equal(git('status', '--porcelain'), '')
        assert.match(git('log', '-1', '--format=%s'), /^Create acme from .+ \(base\)$/)
        // .env is ignored: the secrets stay out of the history.
        assert.equal(git('ls-files', 'packages/backend/.env'), '')
    })
})

test('new-project --git: a failed lockfile step leaves the project uncommitted', () => {
    withTemp((dir) => {
        // A pnpm that fails, first on PATH.
        const bin = join(dir, 'bin')
        mkdirSync(bin)
        writeFileSync(join(bin, 'pnpm'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
        const target = join(dir, 'acme')
        withEnv({ ...GIT_IDENTITY, PATH: `${bin}:${process.env.PATH ?? ''}` }, () =>
            assert.throws(
                () => newProject({ name: 'acme', profile: 'base', dir: target, git: true }),
                /not committed/,
            ),
        )
        // The project stays for the user to finish; no history was made.
        assert.equal(existsSync(join(target, 'package.json')), true)
        assert.equal(existsSync(join(target, '.git')), false)
    })
})

test('a failure while making the project removes what it wrote', () => {
    withTemp((dir) => {
        // A template of profiles only: the copy is made, then the steps after it fail (no Makefile).
        const template = join(dir, 'template')
        mkdirSync(join(template, 'modules'), { recursive: true })
        writeFileSync(join(template, 'modules/profiles.json'), '{ "base": [], "full": [] }\n')
        const git = (...args) =>
            execFileSync('git', [
                '-C',
                template,
                '-c',
                'user.email=t@example.com',
                '-c',
                'user.name=t',
                ...args,
            ])
        git('init', '--quiet')
        git('add', '--all')
        git('commit', '--quiet', '--message', 'profiles')
        const target = join(dir, 'acme')
        const logged = []
        assert.throws(() =>
            newProject({
                name: 'acme',
                profile: 'base',
                dir: target,
                lockfile: false,
                templateRoot: template,
                log: (line) => logged.push(line),
            }),
        )
        assert.ok(
            logged.some((line) => line.startsWith('Copying')),
            logged.join('\n'),
        )
        assert.equal(existsSync(target), false)
    })
})

test('refuses a bad name, an unknown profile and a directory inside the template', () => {
    withTemp((dir) => {
        assert.throws(
            () => newProject({ name: 'Acme', profile: 'base', dir: join(dir, 'x') }),
            /kebab-case/,
        )
        assert.throws(
            () => newProject({ name: 'acme', profile: 'tiny', dir: join(dir, 'x') }),
            /PROFILE must be one of base, full/,
        )
        assert.throws(
            () => newProject({ name: 'acme', profile: 'base', dir: join(ROOT, 'acme') }),
            /inside the template/,
        )
        assert.throws(
            () => newProject({ name: 'acme', profile: 'base', dir: join(dir, 'x'), repo: 'acme' }),
            /--repo/,
        )
        assert.equal(existsSync(join(dir, 'x')), false)
    })
    assert.equal(
        targetProblem(ROOT),
        `${ROOT} is inside the template checkout: choose a directory outside it`,
    )
})

test('the rename rule: addresses before the name, every spelling', () => {
    const rules = renameRules({ name: 'acme-shop', repo: 'acme/shop-app' })
    let text = [
        'https://github.com/Blazheiko/vibe-template/blob/main/x.ts',
        'https://blazheiko.github.io/vibe-template/backend/',
        "base: '/vibe-template/',",
        'name: vibe-template',
        'PGSQL_DB_NAME=vibe_template',
        "name: 'Vibe Template',",
        "shortName: 'Vibe',",
        'APP_NAME=uwebsockets-api',
    ].join('\n')
    for (const [from, to] of rules) text = text.replaceAll(from, to)
    assert.equal(
        text,
        [
            'https://github.com/acme/shop-app/blob/main/x.ts',
            'https://acme.github.io/shop-app/backend/',
            "base: '/shop-app/',",
            'name: acme-shop',
            'PGSQL_DB_NAME=acme_shop',
            "name: 'Acme Shop',",
            "shortName: 'Acme Shop',",
            'APP_NAME=acme-shop',
        ].join('\n'),
    )
    assert.equal(titleOf('a-very-long-project-name'), 'A Very Long Project Name')
})

test('rename leaves the exceptions and binary files, and check-names finds what is left', () => {
    withTemp((root) => {
        const write = (path, content) => {
            mkdirSync(dirname(join(root, path)), { recursive: true })
            writeFileSync(join(root, path), content)
        }
        write('README.md', '# vibe-template\n')
        write('LICENSE', 'Copyright (c) 2026 vibe-template contributors\n')
        write('docs/adr/0001.md', 'vibe-template history\n')
        write('logo.bin', Buffer.from([0, 118, 105, 98, 101]))
        write('node_modules/x/index.js', 'vibe-template\n')
        write(
            'documentation/.vitepress/dist/guide/x.html',
            '<a href="https://blazheiko.github.io/vibe-template/">x</a>\n',
        )
        write('documentation/.vitepress/dist/reference/author.html', 'vibe-template\n')

        assert.deepEqual(applyRename(root, renameRules({ name: 'acme', repo: 'o/acme' })), [
            'README.md',
        ])
        assert.equal(read(root, 'README.md'), '# acme\n')
        assert.match(read(root, 'LICENSE'), /vibe-template/)
        // Built output is not renamed but checked: it is rebuilt from the renamed sources.
        assert.deepEqual(templateMentions(root), [
            'documentation/.vitepress/dist/guide/x.html:1: <a href="https://blazheiko.github.io/vibe-template/">x</a>',
        ])
    })
})

test('joinMigrationChain removes folders and links the next snapshot over them', () => {
    withTemp((root) => {
        const dir = join(root, MIGRATIONS)
        const snap = (folder, id, prevIds) => {
            mkdirSync(join(dir, folder), { recursive: true })
            writeFileSync(
                join(dir, folder, 'snapshot.json'),
                JSON.stringify({ id, prevIds }, null, 2),
            )
        }
        snap('1_init', 'a', ['00000000-0000-0000-0000-000000000000'])
        snap('2_module', 'b', ['a'])
        snap('3_other_module', 'c', ['b'])
        snap('4_base', 'd', ['c'])
        assert.deepEqual(joinMigrationChain(root, ['2_module', '3_other_module']), ['4_base'])
        assert.deepEqual(readdirSync(dir).sort(), ['1_init', '4_base'])
        assert.deepEqual(JSON.parse(read(root, `${MIGRATIONS}/4_base/snapshot.json`)).prevIds, [
            'a',
        ])
    })
})

test('removeEnvVariables drops the variables and a comment left without them', () => {
    const text = [
        'A=1',
        '# about B and C',
        'B=2',
        'C=3',
        '# about D',
        'D=4',
        'E=5',
        '',
        '# only X',
        'X=',
        '',
        'Z=9',
        '',
    ].join('\n')
    assert.equal(
        removeEnvVariables(text, ['B', 'C', 'E', 'X']),
        ['A=1', '# about D', 'D=4', '', 'Z=9', ''].join('\n'),
    )
})

test('the template (profile full) runs the pinned pgvector image new-project and template:add set', () => {
    const image = /^POSTGRES_IMAGE=(.+)$/m.exec(
        readFileSync(join(ROOT, 'packages/backend/.env.example'), 'utf8'),
    )?.[1]
    assert.equal(image, POSTGRES_IMAGES.pgvector)
    assert.match(POSTGRES_IMAGES.pgvector, /^pgvector\/pgvector:\d+\.\d+\.\d+-pg\d+-[a-z]+$/)
})

test('reconcileEnv: the image of the profile, the name when missing; other lines stay', () => {
    const example = 'APP_KEY=\nPOSTGRES_IMAGE=postgres:16\n'
    const project = 'APP_KEY=new\nAPP_NAME=acme\nREDIS_PREFIX=acme:\n'
    assert.deepEqual(
        reconcileEnv('APP_KEY=mine\nPOSTGRES_IMAGE=pgvector/x\nAPP_NAME=own\n', example, project),
        {
            text: 'APP_KEY=mine\nPOSTGRES_IMAGE=postgres:16\nAPP_NAME=own\nREDIS_PREFIX=acme:\n',
            changes: ['POSTGRES_IMAGE=postgres:16 (was pgvector/x)', 'REDIS_PREFIX added'],
        },
    )
    const same = 'POSTGRES_IMAGE=postgres:16\nAPP_NAME=a\n# REDIS_PREFIX=x:\n'
    assert.deepEqual(reconcileEnv(same, example, project), { text: same, changes: [] })
    // A value still the template's default follows the project; one set by hand stays.
    const template = 'PGSQL_DB_NAME=tpl\nPGSQL_USER=postgres\nAPP_KEY=\n'
    const projectExample = 'PGSQL_DB_NAME=acme\nPGSQL_USER=postgres\nAPP_KEY=\n'
    assert.deepEqual(
        reconcileEnv(
            'PGSQL_DB_NAME=tpl\nPGSQL_USER=me\nAPP_KEY=secret\nAPP_NAME=a\nREDIS_PREFIX=a:\n',
            projectExample,
            project,
            template,
        ),
        {
            text: 'PGSQL_DB_NAME=acme\nPGSQL_USER=me\nAPP_KEY=secret\nAPP_NAME=a\nREDIS_PREFIX=a:\n',
            changes: ["PGSQL_DB_NAME (the template's default) set to the project's"],
        },
    )
})

test('the small parts', () => {
    assert.equal(setEnv('A=1\nB=2\n', 'B', '3'), 'A=1\nB=3\n')
    assert.equal(setEnv('A=1', 'C', 'x'), 'A=1\nC=x\n')
    assert.equal(httpsRepository('git@github.com:o/r.git'), 'https://github.com/o/r')
    assert.equal(httpsRepository('https://github.com/o/r.git'), 'https://github.com/o/r')
    assert.equal(httpsRepository('/local/path'), null)
    assert.equal(postgresImageFor([{ infrastructure: {} }]), 'postgres:16')
    assert.equal(
        postgresImageFor([{ infrastructure: { postgres: 'pgvector' } }]),
        'pgvector/pgvector:1.0.0-pg16-trixie',
    )
    assert.deepEqual(
        parseArgs(['--name', 'acme', '--profile', 'full', '--git', '--repo', 'o/acme']),
        {
            command: 'create',
            git: true,
            inPlace: false,
            lockfile: true,
            name: 'acme',
            profile: 'full',
            repo: 'o/acme',
        },
    )
    assert.deepEqual(parseArgs(['check-names', '--root', '/x']), {
        command: 'check-names',
        git: false,
        inPlace: false,
        lockfile: true,
        root: '/x',
    })
    assert.throws(() => parseArgs(['--name']), /--name needs a value/)
    assert.throws(() => parseArgs(['--bogus']), /unknown argument/)
    assert.deepEqual(
        parseArgs([
            '--in-place',
            '--name',
            'acme',
            '--profile',
            'base',
            '--template-repo',
            '/t',
            '--template-commit',
            'abc',
        ]),
        {
            command: 'create',
            git: false,
            inPlace: true,
            lockfile: true,
            name: 'acme',
            profile: 'base',
            templateRepository: '/t',
            templateCommit: 'abc',
        },
    )
})

// GitHub's "Use this template": a repository with one commit of the template's tree. The template
// repository is this checkout (a local path: no network).
const useThisTemplate = (dir) => {
    const archive = execFileSync('git', ['-C', ROOT, 'archive', '--format=tar', 'HEAD'], {
        maxBuffer: 1024 * 1024 * 1024,
    })
    execFileSync('tar', ['-x', '-C', dir], { input: archive })
    const git = (...args) =>
        execFileSync(
            'git',
            ['-C', dir, '-c', 'user.name=copy', '-c', 'user.email=copy@example.com', ...args],
            { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
        )
    git('init', '--quiet', '--initial-branch=main')
    git('add', '--all')
    git('commit', '--quiet', '--message', 'Initial commit')
    git('remote', 'add', 'origin', 'https://github.com/someone/acme-app.git')
    return git
}

// Git in `dir` with an identity of its own, its output as text.
const gitAt =
    (dir) =>
    (...args) =>
        execFileSync(
            'git',
            ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args],
            { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
        )

// Small repositories: the checks read only the history and the status, not the template's files.
test('--in-place refuses the template checkout (its history), a shallow clone and a changed copy', () => {
    withTemp((dir) => {
        const copy = join(dir, 'copy')
        mkdirSync(copy)
        const git = gitAt(copy)
        git('init', '--quiet', '--initial-branch=main')
        writeFileSync(join(copy, 'README.md'), 'one\n')
        git('add', '--all')
        git('commit', '--quiet', '--message', 'Initial commit')
        assert.equal(inPlaceProblem(copy), null, 'a fresh copy: one commit, nothing changed')
        writeFileSync(join(copy, 'README.md'), 'changed\n')
        assert.match(inPlaceProblem(copy), /uncommitted changes/)

        // The template checkout: a history of more than one commit.
        git('commit', '--quiet', '--all', '--message', 'Second commit')
        assert.match(inPlaceProblem(copy), /has 2 commits: --in-place takes a fresh copy/)

        // A shallow clone of it shows one commit: refused for being shallow.
        const shallow = join(dir, 'shallow')
        execFileSync('git', ['clone', '--quiet', '--depth=1', `file://${copy}`, shallow], {
            stdio: 'ignore',
        })
        assert.equal(gitAt(shallow)('rev-list', '--count', 'HEAD').trim(), '1')
        assert.match(
            inPlaceProblem(shallow),
            /shallow clone \(git clone --depth\).*without --depth/,
        )

        assert.match(inPlaceProblem(join(dir, 'none')), /not a Git checkout/)
    })
})

/** Every file and folder under `dir` but `.git`: path, mode and a hash of the bytes. */
const snapshot = (dir) => {
    const found = []
    const walk = (rel) => {
        for (const entry of readdirSync(join(dir, rel), { withFileTypes: true }).sort((a, b) =>
            a.name.localeCompare(b.name),
        )) {
            const path = rel === '' ? entry.name : `${rel}/${entry.name}`
            if (path === '.git') continue
            const mode = (statSync(join(dir, path)).mode & 0o7777).toString(8)
            if (entry.isDirectory()) {
                found.push(`${path}/ ${mode}`)
                walk(path)
            } else {
                const hash = createHash('sha1')
                    .update(readFileSync(join(dir, path)))
                    .digest('hex')
                found.push(`${path} ${mode} ${hash}`)
            }
        }
    }
    walk('')
    return found
}

test('--in-place changes nothing on a short --template-commit, a local file in the way, or a failure half-way', () => {
    withTemp((dir) => {
        const git = useThisTemplate(dir)
        const options = {
            name: 'acme',
            profile: 'base',
            root: dir,
            templateRepository: ROOT,
            lockfile: false,
        }
        const before = snapshot(dir)
        const unchanged = (what) => {
            assert.deepEqual(snapshot(dir), before, `${what}: the tree is as before`)
            assert.equal(git('status', '--porcelain'), '', `${what}: git status is clean`)
            assert.equal(existsSync(join(dir, 'scripts/new-project.mjs')), true, what)
            assert.equal(git('rev-parse', '--is-shallow-repository').trim(), 'false', what)
        }

        // .template.json records a full SHA: template:add takes no other.
        const head = git('rev-parse', 'HEAD').trim()
        assert.throws(
            () => newProjectInPlace({ ...options, templateCommit: head.slice(0, 8) }),
            /--template-commit must be the full 40-character SHA/,
        )
        unchanged('short --template-commit')

        // An ignored, non-empty folder where the project writes a file: refused before any change.
        writeFileSync(join(dir, '.git/info/exclude'), '.template.json\n')
        mkdirSync(join(dir, '.template.json'))
        writeFileSync(join(dir, '.template.json/local.txt'), 'local\n')
        const inTheWay = snapshot(dir)
        assert.throws(
            () => newProjectInPlace(options),
            /nothing was changed: local files that Git does not track[^]*\.template\.json\/: a local folder where the project has a file/,
        )
        assert.deepEqual(snapshot(dir), inTheWay, 'the folder in the way: the tree is as before')
        rmSync(join(dir, '.template.json'), { recursive: true })
        unchanged('a local folder in the way')

        // A folder the process cannot write: refused before the first deletion.
        if (process.getuid?.() !== 0) {
            chmodSync(join(dir, 'modules/ai'), 0o555)
            try {
                assert.throws(
                    () => newProjectInPlace(options),
                    /changed nothing: these paths cannot be changed \(permissions\):\n {2}modules\/ai\/: the folder is not writable/,
                )
            } finally {
                chmodSync(join(dir, 'modules/ai'), 0o755)
            }
            unchanged('a folder that is not writable')
        }

        // A failure half-way (after the deletions, among the writes): every step is put back.
        for (const faultAt of [5, 1500]) {
            assert.throws(
                () => newProjectInPlace({ ...options, faultAt }),
                new RegExp(`failed and was undone: fault injected at step ${String(faultAt)}`),
            )
            unchanged(`a failure at step ${String(faultAt)}`)
        }
    })
})

test('--in-place: a copy of "Use this template" becomes the project, the template commit found by its tree', () => {
    withTemp((dir) => {
        const git = useThisTemplate(dir)
        // What `pnpm install` and `make env` leave in a copy: ignored, they survive the conversion.
        mkdirSync(join(dir, 'node_modules'))
        writeFileSync(join(dir, 'node_modules/kept.txt'), 'ignored\n')
        // `make env` before the conversion: the template's image (pgvector), a secret of its own.
        const example = read(dir, 'packages/backend/.env.example')
        writeFileSync(
            join(dir, 'packages/backend/.env'),
            setEnv(example, 'APP_KEY', 'local-secret'),
            { mode: 0o600 },
        )
        assert.match(example, /^POSTGRES_IMAGE=pgvector\//m)
        const lines = []
        const head = execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], {
            encoding: 'utf8',
        }).trim()
        const result = newProjectInPlace({
            name: 'acme',
            profile: 'base',
            root: dir,
            templateRepository: ROOT,
            lockfile: false,
            log: (line) => lines.push(line),
        })
        assert.equal(result.dir, dir)
        assert.deepEqual(result.modules, [])
        assert.equal(result.secrets, undefined, 'the local .env is kept: no new secrets')
        // The kept .env: its secret stays, the image is the profile's (Compose reads .env).
        const env = read(dir, 'packages/backend/.env')
        assert.match(env, /^APP_KEY=local-secret$/m)
        assert.match(env, /^POSTGRES_IMAGE=postgres:16$/m)
        assert.match(read(dir, 'packages/backend/.env.example'), /^POSTGRES_IMAGE=postgres:16$/m)
        assert.match(env, /^APP_NAME=acme$/m)
        assert.match(env, /^PGSQL_DB_NAME=acme$/m, "the template's default database name follows")
        assert.equal(statSync(join(dir, 'packages/backend/.env')).mode & 0o777, 0o600)
        assert.ok(
            lines.some((line) =>
                /changed for the project: POSTGRES_IMAGE=postgres:16 \(was pgvector\/.*\), PGSQL_DB_NAME \(the template's default\) set to the project's, APP_NAME added, REDIS_PREFIX added$/.test(
                    line,
                ),
            ),
            'the change is printed, no secret',
        )
        assert.ok(!lines.join('\n').includes('local-secret'))
        const record = JSON.parse(read(dir, '.template.json'))
        assert.equal(record.template.commit, head, 'the template commit of the copy')
        assert.equal(record.template.tree, git('rev-parse', 'HEAD^{tree}').trim())
        assert.equal(record.template.repository, ROOT)
        assert.deepEqual(record.project, { name: 'acme', repository: 'someone/acme-app' })
        // The checkout stays: its history, its remote; the template's own tools are gone.
        assert.equal(git('rev-list', '--count', 'HEAD').trim(), '1')
        assert.equal(
            git('rev-parse', '--is-shallow-repository').trim(),
            'false',
            'not made shallow',
        )
        assert.equal(statSync(join(dir, 'init.sh')).mode & 0o111, 0o111, 'modes kept')
        assert.equal(existsSync(join(dir, 'scripts/new-project.mjs')), false)
        // No module manifest in base: the emptied folder goes (Git keeps no empty folder).
        assert.equal(existsSync(join(dir, 'modules')), false, 'no module manifest in base')
        assert.equal(read(dir, 'node_modules/kept.txt'), 'ignored\n', 'ignored files stay')
        assert.equal(templateMentions(dir).length, 0, 'no mention of the template left')
    })
})
