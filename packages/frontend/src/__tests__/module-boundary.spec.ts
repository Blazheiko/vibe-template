// @vitest-environment node
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { SRC, sourceFiles } from './source-files'

// The module boundary of the frontend (documentation/backend/architecture.md, "Модулі";
// docs/plan/template-simplification-f4-tasks.md, feat-398). The base code imports a module only at
// its assembly points, at named slots (`// @module-slot <name>`), and only through the module's
// public entry (src/modules/<name>/index.ts). The backend holds the same rule in layering.spec.ts.

// A module's name; a string, so the rule reads the same with one module as with several.
type ModuleName = string

// The files of each module, relative to src/: its manifest's entries under packages/frontend/src/
// (modules/<name>/module.json, checked against the tree by `make verify-modules`), tests left
// out. A folder ends with `/`, a file is named in full.
const MODULES_DIR = join(SRC, '../../../modules')
const FRONTEND_SRC = 'packages/frontend/src/'
interface ModuleManifest {
    readonly name: ModuleName
    readonly files: readonly string[]
    readonly slots: readonly { readonly file: string }[]
}
// A generated project holds the manifests of its installed modules only, none at all in `base`.
const MANIFESTS: readonly ModuleManifest[] = (
    existsSync(MODULES_DIR) ? readdirSync(MODULES_DIR, { withFileTypes: true }) : []
)
    .filter((entry) => entry.isDirectory())
    .map(
        (entry) =>
            JSON.parse(
                readFileSync(join(MODULES_DIR, entry.name, 'module.json'), 'utf8'),
            ) as ModuleManifest,
    )
const MODULE_FILES: Readonly<Record<ModuleName, readonly string[]>> = Object.fromEntries(
    MANIFESTS.map((manifest) => [
        manifest.name,
        manifest.files
            .filter((path) => path.startsWith(FRONTEND_SRC))
            .map((path) => path.slice(FRONTEND_SRC.length))
            .filter((path) => !/(^|\/)__tests__\/|\.spec\.ts$/.test(path)),
    ]),
)
/** The rule tests below take files of the `support` module as samples; without it they skip. */
const HAS_SAMPLE_MODULE = 'support' in MODULE_FILES

// The assembly points and the slots each holds. An explicit list: a new one is a decision.
const ASSEMBLY_POINTS: Readonly<Record<string, readonly string[]>> = {
    'router/index.ts': ['router', 'admin-routes'],
    'components/menu/menu-items.ts': ['menu-navigation', 'menu-legal', 'menu-actions'],
    'views/admin/admin-pages.ts': ['admin-pages'],
    'composables/useSessionLifecycle.ts': ['session-reset', 'session-hooks'],
    'components/account/account-sections.ts': ['account-sign-in', 'account-settings'],
    'components/auth/sign-in-options.ts': ['sign-in-options'],
    'components/account/notification-channels.ts': ['notification-channels'],
    'components/dashboard/dashboard-cards.ts': ['dashboard-cards'],
    'utils/error-reporter.ts': ['error-reporters'],
    'utils/palettes.ts': ['palettes'],
    'main.ts': ['app-start'],
}

const ownedBy = (path: string, entry: string): boolean =>
    entry.endsWith('/') ? path.startsWith(entry) : path === entry
const moduleOf = (path: string): ModuleName | undefined =>
    Object.entries(MODULE_FILES).find(([, entries]) =>
        entries.some((entry) => ownedBy(path, entry)),
    )?.[0]
const entryOf = (name: ModuleName): string => `modules/${name}/index.ts`

interface ImportEdge {
    readonly from: string
    readonly to: string | undefined
    readonly specifier: string
}

// Every static, re-exported, side-effect and dynamic import of a file, type-only included (a
// type import of a removed module does not compile either).
const SPECIFIER =
    /(?:\bimport|\bexport)\s[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)|\bimport\s+['"]([^'"]+)['"]/g

/** The file under src/ a specifier names, or undefined for a package or `shared`. */
const resolveSpecifier = (from: string, specifier: string): string | undefined => {
    let base: string
    if (specifier.startsWith('@/')) base = join(SRC, specifier.slice(2))
    else if (specifier.startsWith('.')) base = resolve(dirname(join(SRC, from)), specifier)
    else return undefined
    for (const candidate of [base, `${base}.ts`, `${base}.vue`, join(base, 'index.ts')]) {
        if (existsSync(candidate) && statSync(candidate).isFile()) {
            return candidate.slice(SRC.length)
        }
    }
    return undefined
}

const importsOf = (from: string, text: string): ImportEdge[] =>
    [...text.matchAll(SPECIFIER)].map((match) => {
        const specifier = match[1] ?? match[2] ?? match[3] ?? ''
        return { from, to: resolveSpecifier(from, specifier), specifier }
    })

const files = sourceFiles(SRC, /\.(ts|vue)$/)
    .map((path) => path.slice(SRC.length))
    .filter((path) => !/\.(spec|test)\.ts$/.test(path))
const edges = files.flatMap((path) => importsOf(path, readFileSync(join(SRC, path), 'utf8')))

const boundaryOffenders = (among: readonly ImportEdge[]): string[] =>
    among
        .filter((edge) => {
            const target = edge.to === undefined ? undefined : moduleOf(edge.to)
            if (target === undefined) return false
            // Inside its module a file imports freely; another module (none is required yet)
            // and the base code outside the assembly points not at all.
            const source = moduleOf(edge.from)
            if (source !== undefined) return source !== target
            if (ASSEMBLY_POINTS[edge.from] === undefined) return true
            return edge.to !== entryOf(target)
        })
        .map((edge) => `${edge.from} -> ${edge.specifier}`)

/** The lines that import a module and do not stand in a block under an anchor. */
const unanchoredModuleLines = (text: string, specifiers: readonly string[]): string[] => {
    const lines = text.split('\n')
    const isAnchor = (line: string): boolean => /^\s*\/\/ @module-(imports|slot \S+)$/.test(line)
    return lines.flatMap((line, index) => {
        if (!specifiers.some((specifier) => line.includes(`'${specifier}'`))) return []
        for (let above = index - 1; above >= 0; above--) {
            const previous = lines[above] ?? ''
            if (isAnchor(previous)) return []
            if (previous.trim() === '') break
        }
        return [line.trim()]
    })
}

describe('module boundary', () => {
    it('reads the imports of every source file and resolves the aliases', () => {
        expect(files.length).toBeGreaterThan(100)
        // A specifier of the app that does not resolve would escape the rule.
        expect(
            edges
                .filter((edge) => /^(@\/|\.)/.test(edge.specifier) && edge.to === undefined)
                .map((edge) => `${edge.from} -> ${edge.specifier}`),
        ).toEqual([])
    })

    it.runIf(HAS_SAMPLE_MODULE)('resolves the aliases into a module', () => {
        expect(resolveSpecifier('router/index.ts', '@/modules/support')).toBe(
            'modules/support/index.ts',
        )
        expect(resolveSpecifier('views/admin/admin-pages.ts', '../SupportView.vue')).toBe(
            'views/SupportView.vue',
        )
    })

    it('every file and folder a module names exists', () => {
        expect(
            Object.entries(MODULE_FILES).flatMap(([name, entries]) =>
                entries
                    .filter((entry) => !files.some((file) => ownedBy(file, entry)))
                    .map((entry) => `${name}: ${entry}`),
            ),
        ).toEqual([])
    })

    it('the base code imports a module only at an assembly point, through its index.ts', () => {
        // Every assembly point an installed module has a slot in takes a module: a stale one
        // would check nothing.
        const used = new Set(
            MANIFESTS.flatMap((manifest) =>
                manifest.slots
                    .filter((entry) => entry.file.startsWith(FRONTEND_SRC))
                    .map((entry) => entry.file.slice(FRONTEND_SRC.length)),
            ),
        )
        expect(
            Object.keys(ASSEMBLY_POINTS)
                .filter((point) => used.has(point))
                .filter(
                    (point) =>
                        !edges.some(
                            (edge) =>
                                edge.from === point &&
                                edge.to !== undefined &&
                                moduleOf(edge.to) !== undefined,
                        ),
                ),
        ).toEqual([])
        expect(boundaryOffenders(edges)).toEqual([])
    })

    it.runIf(HAS_SAMPLE_MODULE)(
        'names an import of a module from the base code or past its index.ts',
        () => {
            const samples = [
                ...importsOf('App.vue', "import { useSupportStore } from '@/stores/support'"),
                ...importsOf(
                    'stores/user.ts',
                    "import type { SupportChatMessage } from '@/stores/support'",
                ),
                ...importsOf(
                    'views/DashboardView.vue',
                    "const page = () => import('@/views/SupportView.vue')",
                ),
                // An assembly point past the entry.
                ...importsOf(
                    'router/index.ts',
                    "const kb = () => import('@/views/admin/AdminKnowledgeBaseView.vue')",
                ),
                ...importsOf(
                    'composables/useSessionLifecycle.ts',
                    "import { useSupportStore } from '../stores/support'",
                ),
            ]
            expect(samples.map((sample) => sample.to)).not.toContain(undefined)
            expect(boundaryOffenders([...edges, ...samples])).toEqual(
                samples.map((sample) => `${sample.from} -> ${sample.specifier}`),
            )
            expect(
                boundaryOffenders(
                    importsOf('router/index.ts', "import { a } from '@/modules/support'"),
                ),
            ).toEqual([])
        },
    )

    it('every assembly point holds its slots, and takes a module in a block under its anchor', () => {
        const problems = Object.entries(ASSEMBLY_POINTS).flatMap(([point, slots]) => {
            const text = readFileSync(join(SRC, point), 'utf8')
            const missing = slots
                .filter((slot) => !text.includes(`// @module-slot ${slot}\n`))
                .map((slot) => `${point}: no slot ${slot}`)
            const specifiers = edges
                .filter(
                    (edge) =>
                        edge.from === point &&
                        edge.to !== undefined &&
                        moduleOf(edge.to) !== undefined,
                )
                .map((edge) => edge.specifier)
            return [
                ...missing,
                ...unanchoredModuleLines(text, specifiers).map((line) => `${point}: ${line}`),
            ]
        })
        expect(problems).toEqual([])
        expect(
            unanchoredModuleLines(
                [
                    '// @module-imports',
                    "import { a } from '@/modules/support'",
                    '',
                    "import { b } from '@/modules/support'",
                ].join('\n'),
                ['@/modules/support'],
            ),
        ).toEqual(["import { b } from '@/modules/support'"])
    })
})
