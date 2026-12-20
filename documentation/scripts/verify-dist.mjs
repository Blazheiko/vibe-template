// Verifies the built site in .vitepress/dist (plan §5, stage 4; task list T2.1–T2.5).
// Content checks look only inside the article container (.vp-doc), never at nav/sidebar/footer.
// Usage: node scripts/verify-dist.mjs   (after `vitepress build`)

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'node-html-parser'
import { parse as parseYaml } from 'yaml'
import {
    classifyUrl,
    countMermaidBlocks,
    deriveMarkers,
    extractIncludes,
    markdownToDist,
    missingTwins,
    stripInlineMarkdown,
    normalizeText,
    resolveInternalUrl,
    srcsetUrls,
    uncoveredPaths,
    workflowPaths,
} from './verify/lib.mjs'
import { allPages, SECOND_LOCALES } from '../.vitepress/sidebar.ts'

const BASE = '/vibe-template/'
const MIN_ARTICLE_CHARS = 300
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIST = path.join(ROOT, '.vitepress', 'dist')
const REPO = path.resolve(ROOT, '..')
const WORKFLOW = path.join(REPO, '.github', 'workflows', 'docs.yml')
const SKIP_DIRS = new Set(['.vitepress', 'node_modules', 'public', 'scripts'])

/**
 * A page without a twin in the other locale: 'error' (this template keeps both locales in
 * step), 'warn', or 'off' for a site in one language. An app built on the template sets it here.
 */
const TWINS = 'error'

/** Home page (layout: home) checks (T2.3a), one per locale. */
const HOMES = [
    {
        page: 'index.md',
        name: 'vibe-template',
        tagline: 'розробки застосунків з AI-агентами',
    },
    {
        page: 'en/index.md',
        name: 'vibe-template',
        tagline: 'development of applications with AI agents',
    },
]

/**
 * Explicit include markers, keyed by include path as written in the directive.
 * Required for partial includes (#region / {lines}); optional override otherwise.
 */
const INCLUDE_MARKERS = {
    // Code samples of guide/http-request.md and guide/http-response.md (both locales): the
    // heading above the sample and one token of the included code (a <pre> is matched as its
    // highlighted HTML, so the token must not span several Shiki spans).
    '../../packages/shared/src/contracts/account.ts#update-profile': {
        heading: 'Приклад запиту',
        text: "'/account/profile'",
    },
    '../../packages/backend/src/app/features/account/routes.ts#update-profile-route': {
        heading: 'Приклад запиту',
        text: 'AccountController.updateProfile',
    },
    '../../packages/shared/src/schemas/account/update-profile.ts': {
        heading: '4. Тіло',
        text: "'an object with at least one field'",
    },
    '../../packages/backend/src/app/features/account/account-controller.ts#update-profile': {
        heading: '7. Контролер',
        text: 'presentedSessionTokenOf',
    },
    '../../packages/backend/src/app/features/account/profile-transformer.ts#serialize': {
        heading: '1. Сервіс повертає результат, а не кидає виняток',
        text: 'profileTransformer',
    },
    '../../packages/shared/src/responses/account-controller.ts#profile-schema': {
        heading: '3. Перевірка за ResponseSchema',
        text: 'ProfilePreferencesSchema',
    },
    '../../packages/shared/src/responses/account-controller.ts#update-profile-response': {
        heading: '3. Перевірка за ResponseSchema',
        text: 'WithCanonicalError',
    },
    '../../../packages/shared/src/contracts/account.ts#update-profile': {
        heading: 'Request example',
        text: "'/account/profile'",
    },
    '../../../packages/backend/src/app/features/account/routes.ts#update-profile-route': {
        heading: 'Request example',
        text: 'AccountController.updateProfile',
    },
    '../../../packages/shared/src/schemas/account/update-profile.ts': {
        heading: '4. Body',
        text: "'an object with at least one field'",
    },
    '../../../packages/backend/src/app/features/account/account-controller.ts#update-profile': {
        heading: '7. Controller',
        text: 'presentedSessionTokenOf',
    },
    '../../../packages/backend/src/app/features/account/profile-transformer.ts#serialize': {
        heading: '1. The service returns a result, it does not throw an exception',
        text: 'profileTransformer',
    },
    '../../../packages/shared/src/responses/account-controller.ts#profile-schema': {
        heading: '3. Validation against ResponseSchema',
        text: 'ProfilePreferencesSchema',
    },
    '../../../packages/shared/src/responses/account-controller.ts#update-profile-response': {
        heading: '3. Validation against ResponseSchema',
        text: 'WithCanonicalError',
    },
    // Code samples of backend/routing.md, backend/controllers.md and backend/validation.md.
    '../../packages/backend/src/app/features/admin/routes.ts#users-read-group': {
        heading: 'Групи та префікси',
        text: 'AdminUserListQuerySchema',
    },
    '../../packages/backend/src/app/shared/errors/controller-error.ts#map-controller-error': {
        heading: 'Мапінг помилок',
        text: 'ReturnType',
    },
    '../../packages/shared/src/schemas/auth/register-email.ts': {
        heading: 'Схеми',
        text: 'RegisterEmailInputSchema',
    },
    '../../../packages/backend/src/app/features/admin/routes.ts#users-read-group': {
        heading: 'Groups and prefixes',
        text: 'AdminUserListQuerySchema',
    },
    '../../../packages/backend/src/app/shared/errors/controller-error.ts#map-controller-error': {
        heading: 'Error mapping',
        text: 'ReturnType',
    },
    '../../../packages/shared/src/schemas/auth/register-email.ts': {
        heading: 'Schemas',
        text: 'RegisterEmailInputSchema',
    },
}

const errors = []
/** Repo-relative POSIX paths of every include source, collected by checkSources (T3.3). */
const includeSources = new Set()
const fail = (where, message) => errors.push(`${where}: ${message}`)

const htmlCache = new Map()
function loadHtml(relFile) {
    if (!htmlCache.has(relFile)) {
        const abs = path.join(DIST, relFile)
        htmlCache.set(relFile, existsSync(abs) ? parse(readFileSync(abs, 'utf8')) : null)
    }
    return htmlCache.get(relFile)
}

function walk(dir, filter, out = []) {
    for (const entry of readdirSync(dir)) {
        const abs = path.join(dir, entry)
        if (statSync(abs).isDirectory()) {
            if (!SKIP_DIRS.has(entry) || dir !== ROOT) walk(abs, filter, out)
        } else if (filter(entry)) {
            out.push(abs)
        }
    }
    return out
}

function articleOf(relHtml, where) {
    const root = loadHtml(relHtml)
    if (root === null) {
        fail(where, `missing ${relHtml} in dist`)
        return null
    }
    const article = root.querySelector('.vp-doc')
    if (article === null) fail(where, 'no .vp-doc article container')
    return article
}

function textWithoutHeadings(article) {
    const clone = parse(article.outerHTML)
    for (const h of clone.querySelectorAll('h1, h2, h3, h4, h5, h6')) h.remove()
    return normalizeText(clone.textContent)
}

// T2.2 + T2.5: includes and Mermaid, driven by the Markdown sources.
function checkSources() {
    const mdFiles = walk(ROOT, (name) => name.endsWith('.md'))
    for (const mdAbs of mdFiles) {
        const mdRel = path.relative(ROOT, mdAbs).split(path.sep).join('/')
        const source = readFileSync(mdAbs, 'utf8')
        const { html } = markdownToDist(mdRel, BASE)
        const includes = extractIncludes(source)
        let mermaidExpected = countMermaidBlocks(source)
        if (includes.length === 0 && mermaidExpected === 0) continue

        const article = articleOf(html, mdRel)
        if (article === null) continue
        const articleText = normalizeText(article.textContent)
        const headingTexts = article
            .querySelectorAll('h1, h2, h3, h4, h5, h6')
            .map((h) => normalizeText(h.textContent))

        for (const include of includes) {
            const where = `${mdRel} include ${include.raw}`
            const target = include.file.startsWith('@/')
                ? path.join(ROOT, include.file.slice(2))
                : path.resolve(path.dirname(mdAbs), include.file)
            if (!existsSync(target)) {
                fail(where, `source file not found (${path.relative(ROOT, target)})`)
                continue
            }
            includeSources.add(path.relative(REPO, target).split(path.sep).join('/'))
            const included = readFileSync(target, 'utf8')
            mermaidExpected += include.partial ? 0 : countMermaidBlocks(included)

            const markers =
                INCLUDE_MARKERS[include.raw] ??
                (include.partial ? undefined : deriveMarkers(included))
            if (markers === undefined) {
                fail(where, 'partial include needs explicit markers in INCLUDE_MARKERS')
                continue
            }
            if (markers.heading === undefined || markers.text === undefined) {
                fail(where, 'could not derive heading + text markers; add them to INCLUDE_MARKERS')
                continue
            }
            if (!headingTexts.includes(markers.heading)) {
                fail(where, `heading "${markers.heading}" not found in .vp-doc`)
            }
            if (!articleText.includes(markers.text)) {
                fail(where, `text "${markers.text.slice(0, 60)}" not found in .vp-doc`)
            }
        }

        const mermaidFound = article.querySelectorAll('.mermaid').length
        if (mermaidFound !== mermaidExpected) {
            fail(mdRel, `expected ${mermaidExpected} Mermaid container(s), found ${mermaidFound}`)
        }
    }
}

// Every article page (all but the home pages, `layout: home`) is built, starts with the h1 of its
// source and has enough text, and is placed in a sidebar or opts out with `sidebar: false`. The
// pages are read by the same parser the sidebar build uses (.vitepress/sidebar.ts).
function checkKeyPages() {
    let pages
    try {
        pages = allPages(ROOT)
    } catch (error) {
        fail('sidebar', error instanceof Error ? error.message : String(error))
        return
    }
    for (const page of pages) {
        if (page.frontmatter.layout === 'home') continue
        if (page.heading === null) {
            fail(page.file, 'no `# ` heading')
            continue
        }
        const h1 = stripInlineMarkdown(page.heading)
        if (page.entries.length === 0 && !page.optOut) {
            fail(
                page.file,
                'no `sidebar` entry in the frontmatter (group and order, or `sidebar: false`)',
            )
        }
        const article = articleOf(markdownToDist(page.file, BASE).html, page.file)
        if (article === null) continue
        const firstH1 = article.querySelector('h1')
        if (firstH1 === null || normalizeText(firstH1.textContent) !== h1) {
            fail(page.file, `expected h1 "${h1}"`)
        }
        const chars = textWithoutHeadings(article).length
        if (chars < MIN_ARTICLE_CHARS) {
            fail(
                page.file,
                `article has ${chars} chars without headings, need ≥ ${MIN_ARTICLE_CHARS}`,
            )
        }
    }
}

// T2.3a: home page hero (no .vp-doc on layout: home).
function checkHome() {
    for (const home of HOMES) checkHomePage(home)
}

function checkHomePage(HOME) {
    const where = HOME.page
    const root = loadHtml(markdownToDist(HOME.page, BASE).html)
    if (root === null) return fail(where, 'missing in dist')
    const hero = root.querySelector('.VPHero')
    if (hero === null) return fail(where, 'no .VPHero')
    const name = normalizeText(hero.querySelector('.name')?.textContent ?? '')
    if (name !== HOME.name) fail(where, `hero name "${name}", expected "${HOME.name}"`)
    const tagline = normalizeText(hero.querySelector('.tagline')?.textContent ?? '')
    if (!tagline.includes(HOME.tagline)) fail(where, `hero tagline missing "${HOME.tagline}"`)
    const actions = hero.querySelectorAll('.actions a')
    if (actions.length === 0) fail(where, 'hero has no action links')
    // Action hrefs are validated by checkUrls like every other link.
}

// i18n: every page of the root locale has a twin in each SECOND_LOCALES folder and vice versa
// (TWINS above).
function checkTranslations() {
    if (TWINS === 'off') return
    const files = walk(ROOT, (name) => name.endsWith('.md')).map((abs) =>
        path.relative(ROOT, abs).split(path.sep).join('/'),
    )
    for (const locale of SECOND_LOCALES) {
        for (const { page, message } of missingTwins(files, locale, SECOND_LOCALES)) {
            if (TWINS === 'error') fail(page, message)
            else console.warn(`verify-dist: warning: ${page}: ${message}`)
        }
    }
}

// T2.4: every src/href/srcset in every page.
function checkUrls() {
    const htmlFiles = walk(DIST, (name) => name.endsWith('.html'))
    for (const abs of htmlFiles) {
        const rel = path.relative(DIST, abs).split(path.sep).join('/')
        if (rel === '404.html') continue
        const pageUrl = markdownToDist(rel.replace(/\.html$/, '.md'), BASE).urlPath
        const root = loadHtml(rel)
        const urls = []
        for (const el of root.querySelectorAll('[href], [src], [srcset]')) {
            for (const attr of ['href', 'src']) {
                const value = el.getAttribute(attr)
                if (value !== undefined) urls.push(value)
            }
            const srcset = el.getAttribute('srcset')
            if (srcset !== undefined) urls.push(...srcsetUrls(srcset))
        }

        for (const url of urls) {
            if (classifyUrl(url) === 'skip') continue
            const where = `${rel} → ${url}`
            const resolved = resolveInternalUrl(url, pageUrl, BASE)
            if ('error' in resolved) {
                fail(where, resolved.error)
                continue
            }
            if (resolved.kind === 'asset') {
                if (!existsSync(path.join(DIST, resolved.file)))
                    fail(where, 'asset not found in dist')
                continue
            }
            const target = resolved.candidates.find((c) => existsSync(path.join(DIST, c)))
            if (target === undefined) {
                fail(where, `page not found (${resolved.candidates.join(' | ')})`)
                continue
            }
            if (
                resolved.hash !== '' &&
                loadHtml(target).querySelector(`[id="${resolved.hash}"]`) === null
            ) {
                fail(where, `anchor #${resolved.hash} not found in ${target}`)
            }
        }
    }
}

// T3.3: every include source must trigger the docs workflow, or the site goes stale silently.
function checkWorkflowPaths() {
    const where = path.relative(REPO, WORKFLOW)
    if (!existsSync(WORKFLOW)) return fail(where, 'workflow not found')
    const { pr, push } = workflowPaths(parseYaml(readFileSync(WORKFLOW, 'utf8')))
    for (const [trigger, patterns] of [
        ['pull_request', pr],
        ['push', push],
    ]) {
        if (patterns.length === 0) {
            fail(where, `on.${trigger}.paths is empty`)
            continue
        }
        for (const file of uncoveredPaths([...includeSources], patterns)) {
            fail(where, `include source ${file} is not covered by on.${trigger}.paths`)
        }
    }
}

if (!existsSync(DIST)) {
    console.error(`verify-dist: ${path.relative(ROOT, DIST)} not found — run docs:build first`)
    process.exit(1)
}

checkSources()
checkTranslations()
checkKeyPages()
checkHome()
checkUrls()
checkWorkflowPaths()

if (errors.length > 0) {
    console.error(`verify-dist: ${errors.length} problem(s)\n`)
    for (const e of errors) console.error(`  ✖ ${e}`)
    process.exit(1)
}
console.log('verify-dist: all checks passed')
