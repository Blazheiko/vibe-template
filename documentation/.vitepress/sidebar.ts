// The sidebars, built from the pages themselves: a page that should be in a sidebar says where in
// its frontmatter, so a new page is one file per locale and nothing else.
//
//   ---
//   sidebar:
//       group: backend      # a group id of SIDEBAR_GROUPS in config.ts
//       order: 30           # position in the group, ascending
//       label: Architecture # optional; the page's `# ` heading otherwise
//   ---
//
// A page listed in two groups gives a list of such entries. `sidebar: false` keeps an article out
// of every sidebar (docs:verify asks every article for one or the other); the home pages have none.
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { DefaultTheme } from 'vitepress'
import { parse } from 'yaml'

export interface SidebarGroup {
    id: string
    /** The group's heading in this locale. */
    title: string
    /** Sidebar roots (URL prefixes without the locale prefix, e.g. `/backend/`) it appears under. */
    roots: string[]
}

export interface SidebarEntry {
    group: string
    order: number
    label?: string
}

export interface SidebarPage {
    /** Path relative to the docs root, e.g. `en/backend/architecture.md`. */
    file: string
    link: string
    title: string
    entries: SidebarEntry[]
}

const SKIP_DIRS = new Set(['.vitepress', 'node_modules', 'public', 'scripts'])

function markdownFiles(dir: string, root: string, out: string[] = []): string[] {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
            if (!SKIP_DIRS.has(entry.name)) markdownFiles(path.join(dir, entry.name), root, out)
        } else if (entry.name.endsWith('.md')) {
            out.push(path.relative(root, path.join(dir, entry.name)).split(path.sep).join('/'))
        }
    }
    return out
}

/** The frontmatter object of a page, or `{}`. */
export function frontmatterOf(markdown: string): Record<string, unknown> {
    const match = /^---\n([\s\S]*?)\n---\n/.exec(markdown)
    if (match === null) return {}
    const value: unknown = parse(match[1] ?? '')
    return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

/** The text of the first `# ` heading, without inline Markdown. */
export function titleOf(markdown: string): string {
    const heading = /^# (.+)$/m.exec(markdown)?.[1] ?? ''
    return heading
        .replace(/`([^`]*)`/g, '$1')
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .trim()
}

function entriesOf(file: string, value: unknown): SidebarEntry[] {
    if (value === undefined || value === false) return []
    const list = Array.isArray(value) ? value : [value]
    return list.map((raw: unknown) => {
        const entry = raw as Partial<SidebarEntry> | null
        if (
            entry === null ||
            typeof entry.group !== 'string' ||
            typeof entry.order !== 'number' ||
            (entry.label !== undefined && typeof entry.label !== 'string')
        ) {
            throw new Error(
                `${file}: sidebar entries need { group: string, order: number, label?: string }`,
            )
        }
        return entry.label === undefined
            ? { group: entry.group, order: entry.order }
            : { group: entry.group, order: entry.order, label: entry.label }
    })
}

/** Every page of one locale (`''` for the root locale, `'en'`), with its sidebar entries. */
export function sidebarPages(docsRoot: string, locale: string): SidebarPage[] {
    const prefix = locale === '' ? '' : `${locale}/`
    return markdownFiles(docsRoot, docsRoot)
        .filter((file) => (locale === '' ? !/^[a-z]{2}\//.test(file) : file.startsWith(prefix)))
        .sort()
        .map((file) => {
            const markdown = readFileSync(path.join(docsRoot, file), 'utf8')
            const route = file.replace(/(^|\/)index\.md$/, '$1').replace(/\.md$/, '')
            return {
                file,
                link: `/${route}`,
                title: titleOf(markdown),
                entries: entriesOf(file, frontmatterOf(markdown)['sidebar']),
            }
        })
}

/** The sidebar of one locale from its pages and the group list (the groups keep their order). */
export function buildSidebar(
    pages: SidebarPage[],
    groups: SidebarGroup[],
    localePrefix: string,
): DefaultTheme.SidebarMulti {
    const known = new Set(groups.map((group) => group.id))
    for (const page of pages) {
        for (const entry of page.entries) {
            if (!known.has(entry.group)) {
                throw new Error(`${page.file}: unknown sidebar group "${entry.group}"`)
            }
        }
    }
    const sidebar: DefaultTheme.SidebarMulti = {}
    for (const group of groups) {
        const items = pages
            .flatMap((page) =>
                page.entries
                    .filter((entry) => entry.group === group.id)
                    .map((entry) => ({ page, entry })),
            )
            .sort((a, b) =>
                a.entry.order !== b.entry.order
                    ? a.entry.order - b.entry.order
                    : a.page.link.localeCompare(b.page.link),
            )
            .map(({ page, entry }) => ({ text: entry.label ?? page.title, link: page.link }))
        if (items.length === 0) continue
        for (const root of group.roots) {
            const key = `${localePrefix}${root}`
            const list = (sidebar[key] ??= []) as DefaultTheme.SidebarItem[]
            list.push({ text: group.title, items })
        }
    }
    return sidebar
}
