import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, sep } from 'node:path'

// GitHub links from the documentation to the code of the template repository
// (`<repository>/blob/main/<path>`, `<repository>/tree/main/<path>`) must name a path that exists
// in the working tree. Only links to the template repository are checked; paths in backticks are
// not links (examples, placeholders, files a tutorial creates) and are left alone.

/** The markdown sources whose code links are checked, relative to the repository root. */
export const LINK_SOURCE_ROOTS = [
    { dir: 'documentation', recursive: true },
    { dir: 'docs/adr', recursive: false },
    { dir: '.claude/skills', recursive: true, name: 'SKILL.md' },
]
export const LINK_SOURCE_FILES = ['packages/backend/README.md']

/** Build output and dependencies: not sources. */
const isSkippedDir = (posix) =>
    posix.split('/').includes('node_modules') || /(^|\/)\.vitepress\/(dist|cache)$/.test(posix)

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * The code links of a markdown text to `repository` on `main`: their path in the repository
 * (anchor and query dropped, percent-encoding decoded) and the line they stand on.
 */
export function codeLinksOf(text, repository) {
    const pattern = new RegExp(
        `${escapeRegExp(repository.replace(/\/+$/, ''))}/(blob|tree)/main/([^\\s)<>"'\`\\]]+)`,
        'g',
    )
    const links = []
    const lines = text.split('\n')
    lines.forEach((line, index) => {
        for (const match of line.matchAll(pattern)) {
            const raw = (match[2] ?? '')
                .replace(/[?#].*$/, '')
                // Sentence punctuation after a bare URL is not part of the path.
                .replace(/[.,;:!]+$/, '')
                .replace(/\/+$/, '')
            let path = raw
            try {
                path = decodeURIComponent(raw)
            } catch {
                // A malformed escape stays as written; the path then does not exist and is reported.
            }
            links.push({ kind: match[1], path, line: index + 1, url: match[0] })
        }
    })
    return links
}

const walk = (root, dir, recursive, name) => {
    const absolute = join(root, dir)
    if (!existsSync(absolute)) return []
    return readdirSync(absolute, { withFileTypes: true }).flatMap((entry) => {
        const path = join(dir, entry.name)
        const posix = path.split(sep).join('/')
        if (entry.isDirectory()) {
            return recursive && !isSkippedDir(posix) ? walk(root, path, recursive, name) : []
        }
        if (name !== undefined ? entry.name !== name : !entry.name.endsWith('.md')) return []
        return [posix]
    })
}

/** The markdown files whose code links are checked, relative to `root`, sorted. */
export function linkSources(root) {
    return [
        ...LINK_SOURCE_ROOTS.flatMap(({ dir, recursive, name }) =>
            walk(root, dir, recursive, name),
        ),
        ...LINK_SOURCE_FILES.filter((file) => existsSync(join(root, file))),
    ].sort()
}

/** Every code link of the sources under `root` whose path does not exist there. */
export function brokenCodeLinks(root, repository) {
    return linkSources(root).flatMap((file) =>
        codeLinksOf(readFileSync(join(root, file), 'utf8'), repository)
            .filter(({ path }) => path === '' || !existsSync(join(root, path)))
            .map(({ line, url }) => `${file}:${line} ${url}`),
    )
}

/**
 * A project made from the template records it in `.template.json`: its documentation still links
 * into the template, and the base profile drops module files those pages name, so the links are
 * checked in the template only.
 */
export const isGeneratedProject = (root) => existsSync(join(root, '.template.json'))
