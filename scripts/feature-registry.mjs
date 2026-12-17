// The mechanical steps of the feature registry (docs/agents/workflow.md):
// - `next-id`: the next free feature id. Every id ever used stays reserved, so it is the next after
//   the highest id named in feature_list.json and docs/history/features-archive.json (the working
//   tree and origin/dev), in the remote branches and in the open PRs (title, branch, body). An id
//   merely mentioned there counts too: a reserved id is never handed out twice.
// - `finish`: the last commit of a feature. Moves its row from feature_list.json to the archive as
//   { id, name, status, prs, evidence } and deletes feature-state/<feat-id>/. Refuses a row that is
//   missing, an id already archived, a `done` without a PR and an evidence that is not one line.
//
// Usage:
//   node scripts/feature-registry.mjs next-id [--count <n>] [--offline]
//   node scripts/feature-registry.mjs finish <feat-id> --pr <#n>[,<#n>…] --evidence "<one line>"
//                                            [--status done|cancelled]
// `--offline` skips the open PRs (no `gh`) and says so; the id is then not proven free.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const REPO_ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..')
export const LIST_FILE = 'feature_list.json'
export const ARCHIVE_FILE = 'docs/history/features-archive.json'
export const STATE_DIR = 'feature-state'
const ID = /^feat-\d{3,}$/
const PR = /^#\d+$/

/** The numbers of every `feat-NNN` named in the text. */
export function idNumbers(text) {
    return [...String(text).matchAll(/feat-(\d{3,})/g)].map((match) => Number(match[1]))
}

/** `feat-NNN`, at least three digits. */
export function formatId(number) {
    return `feat-${String(number).padStart(3, '0')}`
}

/** The `count` ids after the highest number of `numbers` (none: from feat-001). */
export function nextIds(numbers, count = 1) {
    const highest = numbers.reduce((max, n) => (n > max ? n : max), 0)
    return Array.from({ length: count }, (_, i) => formatId(highest + 1 + i))
}

/** `#12, 13` → `['#12', '#13']`. */
export function parsePrs(value) {
    if (value === undefined || value.trim() === '') return []
    return value
        .split(',')
        .map((part) => part.trim())
        .filter((part) => part !== '')
        .map((part) => (part.startsWith('#') ? part : `#${part}`))
}

/**
 * The registry after a feature is finished: its row leaves `list`, its entry joins the end of
 * `archive`. Pure: returns new objects, throws on a refusal.
 */
export function finishFeature(list, archive, { id, prs, evidence, status = 'done' }) {
    if (!ID.test(id)) throw new Error(`"${id}" is not a feature id (feat-NNN)`)
    if (status !== 'done' && status !== 'cancelled') {
        throw new Error(`status "${status}": a finished feature is done or cancelled`)
    }
    const row = list.features.find((feature) => feature.id === id)
    if (row === undefined) throw new Error(`${id} has no row in ${LIST_FILE}`)
    if (archive.features.some((feature) => feature.id === id)) {
        throw new Error(`${id} is already in ${ARCHIVE_FILE}`)
    }
    const badPr = prs.find((pr) => !PR.test(pr))
    if (badPr !== undefined) throw new Error(`"${badPr}" is not a PR number (#123)`)
    if (status === 'done' && prs.length === 0) {
        throw new Error(`a done feature names its PR (--pr #123)`)
    }
    const line = String(evidence ?? '').trim()
    if (line === '')
        throw new Error('--evidence is empty: the PR and the check results with counts')
    if (/\n/.test(line))
        throw new Error('--evidence is one line: the full evidence stays in the PR')
    return {
        list: { ...list, features: list.features.filter((feature) => feature.id !== id) },
        archive: {
            ...archive,
            features: [...archive.features, { id, name: row.name, status, prs, evidence: line }],
        },
    }
}

const readJson = (root, file) => JSON.parse(readFileSync(join(root, file), 'utf8'))

/** Output of a command, or null when it fails or is missing. */
function run(command, args, root) {
    const result = spawnSync(command, args, { cwd: root, encoding: 'utf8' })
    return result.status === 0 ? result.stdout : null
}

/** Every text that may name a reserved id; `warnings` lists the sources that could not be read. */
export function collectSources(root, { offline = false } = {}) {
    const texts = []
    const warnings = []
    for (const file of [LIST_FILE, ARCHIVE_FILE]) {
        if (existsSync(join(root, file))) texts.push(readFileSync(join(root, file), 'utf8'))
        const remote = run('git', ['show', `origin/dev:${file}`], root)
        if (remote === null) warnings.push(`origin/dev:${file} not read`)
        else texts.push(remote)
    }
    const branches = run('git', ['for-each-ref', '--format=%(refname)', 'refs/remotes'], root)
    if (branches === null) warnings.push('remote branches not read')
    else texts.push(branches)
    if (offline) {
        warnings.push('open PRs not checked (--offline): the id is not proven free')
    } else {
        const prs = run(
            'gh',
            ['pr', 'list', '--state', 'open', '--limit', '500', '--json', 'title,headRefName,body'],
            root,
        )
        if (prs === null) {
            throw new Error('`gh pr list` failed: sign in (gh auth login) or pass --offline')
        }
        texts.push(prs)
    }
    return { texts, warnings }
}

function format(root, files) {
    const result = spawnSync(
        'pnpm',
        ['exec', 'prettier', '--write', '--log-level', 'warn', ...files],
        {
            cwd: root,
            stdio: 'inherit',
        },
    )
    if (result.status !== 0) throw new Error(`prettier failed on ${files.join(', ')}`)
}

function main(argv, root = REPO_ROOT) {
    const [command, ...rest] = argv
    if (command === 'next-id') {
        const { values } = parseArgs({
            args: rest,
            options: { count: { type: 'string', default: '1' }, offline: { type: 'boolean' } },
        })
        const count = Number(values.count)
        if (!Number.isInteger(count) || count < 1) throw new Error('--count is a whole number ≥ 1')
        const { texts, warnings } = collectSources(root, { offline: values.offline === true })
        for (const warning of warnings) console.error(`warning: ${warning}`)
        console.log(nextIds(texts.flatMap(idNumbers), count).join('\n'))
        return
    }
    if (command === 'finish') {
        const { values, positionals } = parseArgs({
            args: rest,
            allowPositionals: true,
            options: {
                pr: { type: 'string' },
                evidence: { type: 'string' },
                status: { type: 'string', default: 'done' },
            },
        })
        if (positionals.length !== 1) throw new Error('finish takes one feature id')
        const [id] = positionals
        const next = finishFeature(readJson(root, LIST_FILE), readJson(root, ARCHIVE_FILE), {
            id,
            prs: parsePrs(values.pr),
            evidence: values.evidence,
            status: values.status,
        })
        writeFileSync(join(root, LIST_FILE), `${JSON.stringify(next.list, null, 4)}\n`)
        writeFileSync(join(root, ARCHIVE_FILE), `${JSON.stringify(next.archive, null, 4)}\n`)
        format(root, [LIST_FILE, ARCHIVE_FILE])
        const state = join(root, STATE_DIR, id)
        const hadState = existsSync(state)
        rmSync(state, { recursive: true, force: true })
        console.log(
            `${id}: row moved to ${ARCHIVE_FILE}${hadState ? `, ${STATE_DIR}/${id}/ deleted` : ''}`,
        )
        return
    }
    throw new Error(
        'usage: feature-registry.mjs next-id [--count n] [--offline] | finish <feat-id> --pr #n --evidence "…"',
    )
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    try {
        main(process.argv.slice(2))
    } catch (error) {
        console.error(error instanceof Error ? error.message : String(error))
        process.exit(1)
    }
}
