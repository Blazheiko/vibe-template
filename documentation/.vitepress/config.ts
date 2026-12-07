import { defineConfig, type DefaultTheme } from 'vitepress'
import { fileURLToPath } from 'node:url'
import { withMermaid } from 'vitepress-plugin-mermaid'

import { buildSidebar, sidebarPages, type SidebarGroup } from './sidebar'

const repoUrl = 'https://github.com/Blazheiko/vibe-template'
const author = 'Олександр Блажейко'
const authorEmail = 'blazheiko@gmail.com'

const ukSide = {
    frontend: 'Фронтенд',
    playground: 'API Playground',
    landing: 'Лендінг',
    packages: 'Пакети',
    firstDay: 'Перший день',
    guide: 'Гайд',
    backend: 'Бекенд',
    integrations: 'Інтеграції',
    tutorials: 'Туторіали',
}

type Side = typeof ukSide

const ukNav = {
    start: 'Почати навчання',
    backend: 'Бекенд',
    packages: 'Пакети',
    reference: 'Довідник',
}
type Nav = typeof ukNav

/** Sidebar groups of one locale, in display order; pages join them through their frontmatter. */
const sidebarGroups = (side: Side, nav: Nav): SidebarGroup[] => [
    { id: 'first-day', title: side.firstDay, roots: ['/guide/'] },
    { id: 'guide', title: side.guide, roots: ['/guide/'] },
    { id: 'backend', title: side.backend, roots: ['/backend/'] },
    { id: 'integrations', title: side.integrations, roots: ['/backend/'] },
    { id: 'tutorials', title: side.tutorials, roots: ['/backend/'] },
    {
        id: 'packages',
        title: side.packages,
        roots: ['/shared/', '/frontend/', '/playground/', '/landing/'],
    },
    { id: 'reference', title: nav.reference, roots: ['/reference/'] },
]

const DOCS_ROOT = fileURLToPath(new URL('..', import.meta.url))

/** Nav + sidebar for one locale. `p` is the URL prefix ('' for uk, '/en' for en). */
function localeTheme(t: { p: string; nav: Nav; side: Side }): {
    nav: DefaultTheme.NavItem[]
    sidebar: DefaultTheme.Sidebar
} {
    const { p, nav, side } = t
    return {
        nav: [
            { text: nav.start, link: `${p}/guide/introduction` },
            { text: nav.backend, link: `${p}/backend/` },
            {
                text: nav.packages,
                items: [
                    { text: 'shared', link: `${p}/shared/` },
                    { text: side.frontend, link: `${p}/frontend/` },
                    { text: side.playground, link: `${p}/playground/` },
                    { text: side.landing, link: `${p}/landing/` },
                ],
            },
            { text: nav.reference, link: `${p}/reference/scripts` },
        ],
        sidebar: buildSidebar(
            sidebarPages(DOCS_ROOT, p.replace(/^\//, '')),
            sidebarGroups(side, nav),
            p,
        ),
    }
}

const enSide: Side = {
    frontend: 'Frontend',
    playground: 'API Playground',
    landing: 'Landing page',
    packages: 'Packages',
    firstDay: 'Day one',
    guide: 'Guide',
    backend: 'Backend',
    integrations: 'Integrations',
    tutorials: 'Tutorials',
}

const enNav: Nav = {
    start: 'Get started',
    backend: 'Backend',
    packages: 'Packages',
    reference: 'Reference',
}

const uk = localeTheme({ p: '', nav: ukNav, side: ukSide })
const en = localeTheme({ p: '/en', nav: enNav, side: enSide })

const siteUrl = 'https://blazheiko.github.io/vibe-template/'
const jsonLd = (description: string): string =>
    JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: 'vibe-template',
        url: siteUrl,
        description,
        author: {
            '@type': 'Person',
            name: author,
            email: `mailto:${authorEmail}`,
            url: 'https://github.com/Blazheiko',
        },
    })

const ukDescription =
    'Документація full-stack TypeScript шаблону: Vue 3, uWebSockets.js, shared контракти'
const enDescription =
    'Documentation of the full-stack TypeScript template: Vue 3, uWebSockets.js, shared contracts'

const config = withMermaid(
    defineConfig({
        base: '/vibe-template/',
        title: 'vibe-template',
        cleanUrls: true,
        lastUpdated: true,
        ignoreDeadLinks: false,
        // Mermaid 12 за замовчуванням перекладає діаграми ELK і фарбує в redux-color / neo.
        // Тримаємо вигляд Mermaid 11; темну тему плагін і далі ставить сам.
        mermaid: { layout: 'dagre', theme: 'default', look: 'classic' },
        head: [
            ['link', { rel: 'icon', href: '/vibe-template/logo.svg' }],
            ['meta', { name: 'author', content: `${author} <${authorEmail}>` }],
            ['meta', { name: 'creator', content: author }],
            ['meta', { name: 'publisher', content: author }],
            ['meta', { property: 'og:site_name', content: 'vibe-template' }],
            ['meta', { property: 'og:type', content: 'website' }],
            ['meta', { property: 'article:author', content: author }],
            ['link', { rel: 'author', href: '/vibe-template/reference/author' }],
        ],
        themeConfig: {
            logo: '/logo.svg',
            socialLinks: [{ icon: 'github', link: repoUrl }],
            search: {
                provider: 'local',
                options: {
                    locales: {
                        en: {
                            translations: {
                                button: { buttonText: 'Search', buttonAriaLabel: 'Search' },
                                modal: {
                                    noResultsText: 'No results for',
                                    resetButtonTitle: 'Reset search',
                                    footer: {
                                        selectText: 'to select',
                                        navigateText: 'to navigate',
                                        closeText: 'to close',
                                    },
                                },
                            },
                        },
                    },
                },
            },
        },
        locales: {
            root: {
                label: 'Українська',
                lang: 'uk-UA',
                description: ukDescription,
                head: [['script', { type: 'application/ld+json' }, jsonLd(ukDescription)]],
                themeConfig: {
                    nav: uk.nav,
                    sidebar: uk.sidebar,
                    footer: {
                        message: `Автор: ${author} · <a href="mailto:${authorEmail}">${authorEmail}</a>`,
                        copyright: `© ${String(new Date().getFullYear())} ${author}`,
                    },
                    editLink: {
                        pattern: `${repoUrl}/edit/main/documentation/:path`,
                        text: 'Редагувати сторінку на GitHub',
                    },
                    outline: { label: 'На цій сторінці' },
                    docFooter: { prev: 'Попередня', next: 'Наступна' },
                    lastUpdated: { text: 'Оновлено' },
                    langMenuLabel: 'Мова',
                    returnToTopLabel: 'Нагору',
                    sidebarMenuLabel: 'Меню',
                    darkModeSwitchLabel: 'Тема',
                    lightModeSwitchTitle: 'Світла тема',
                    darkModeSwitchTitle: 'Темна тема',
                },
            },
            en: {
                label: 'English',
                lang: 'en-US',
                link: '/en/',
                description: enDescription,
                head: [['script', { type: 'application/ld+json' }, jsonLd(enDescription)]],
                themeConfig: {
                    nav: en.nav,
                    sidebar: en.sidebar,
                    footer: {
                        message: `Author: ${author} · <a href="mailto:${authorEmail}">${authorEmail}</a>`,
                        copyright: `© ${String(new Date().getFullYear())} ${author}`,
                    },
                    editLink: {
                        pattern: `${repoUrl}/edit/main/documentation/:path`,
                        text: 'Edit this page on GitHub',
                    },
                    outline: { label: 'On this page' },
                    docFooter: { prev: 'Previous', next: 'Next' },
                    lastUpdated: { text: 'Updated' },
                    langMenuLabel: 'Language',
                    returnToTopLabel: 'Back to top',
                    sidebarMenuLabel: 'Menu',
                    darkModeSwitchLabel: 'Theme',
                    lightModeSwitchTitle: 'Switch to light theme',
                    darkModeSwitchTitle: 'Switch to dark theme',
                },
            },
        },
    }),
)

// mermaid тягне CJS-залежності (dayjs, fastdom...), які pnpm не піднімає, тож у dev
// бандлимо його цілком. withMermaid дописує ці залежності в include голими іменами,
// а під pnpm Vite їх не знаходить і пише "Failed to resolve dependency" — прибираємо їх.
config.vite = {
    ...config.vite,
    optimizeDeps: { ...config.vite?.optimizeDeps, include: ['mermaid'] },
}

export default config
