import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import {
    collectImports,
    collectTestImports,
    extractFromText,
    extractTestFromText,
    type ImportBinding,
    type ImportEdge,
    MODULES_DIR,
    packageRoot,
    resolveFrom,
    srcDir,
} from './import-graph.js'

// Import rules of the layered architecture (documentation/backend/architecture.md,
// code-issues items 22, 24) and the absence of runtime import cycles, over the import graph of
// the backend sources (import-graph.ts).
const { edges, files, nonLiteralImports } = collectImports()

// The layer rules cover the importers in src/app. Every import form counts, type-only
// included: "not even as types" (documentation/backend/architecture.md).
const offenders = (
    inDir: (path: string) => boolean,
    forbidden: (to: string) => boolean,
    among: readonly ImportEdge[] = edges,
) =>
    among
        .filter(
            (edge) =>
                edge.from.startsWith('app/') &&
                inDir(edge.from) &&
                edge.to !== undefined &&
                forbidden(edge.to),
        )
        .map((edge) => `${edge.from} -> ${edge.specifier}`)

// A feature (app/features/<name>/) holds every layer of one domain in one folder; a file's
// layer is its name: `*-repository.ts`, `*-service.ts`, `*-controller.ts`, `*-transformer.ts`,
// `routes.ts` (HTTP) and `ws-routes.ts` (WS). The layer rules below apply to it as to
// app/shared and app/realtime (by the same suffixes).
const FEATURE = /^app\/features\/([^/]+)\//
const featureOf = (path: string): string | undefined => FEATURE.exec(path)?.[1]
const inFeatureAs =
    (suffix: RegExp) =>
    (path: string): boolean =>
        featureOf(path) !== undefined && suffix.test(path)
const isFeatureRepository = inFeatureAs(/-repository\.ts$/)
const isFeatureService = inFeatureAs(/-service\.ts$/)
const isFeatureController = inFeatureAs(/-controller\.ts$/)
const isFeatureTransformer = inFeatureAs(/-transformer\.ts$/)
const isFeatureHttpRoutes = inFeatureAs(/\/routes\.ts$/)
const isFeatureWsRoutes = inFeatureAs(/\/ws-routes\.ts$/)
/** Either route file of a feature: the same layer, the same rules. */
const isFeatureRoutes = (path: string): boolean =>
    isFeatureHttpRoutes(path) || isFeatureWsRoutes(path)
const isFeatureJobs = inFeatureAs(/\/jobs\.ts$/)

/** The layer of a feature file by its name; a name with no layer makes it a helper. */
type FeatureRole =
    'index' | 'routes' | 'jobs' | 'controller' | 'service' | 'transformer' | 'repository' | 'helper'
const featureRoleOf = (path: string): FeatureRole => {
    if (path.endsWith('/index.ts')) return 'index'
    if (isFeatureRoutes(path)) return 'routes'
    if (isFeatureJobs(path)) return 'jobs'
    if (isFeatureController(path)) return 'controller'
    if (isFeatureService(path)) return 'service'
    if (isFeatureTransformer(path)) return 'transformer'
    if (isFeatureRepository(path)) return 'repository'
    return 'helper'
}

/**
 * Inside a feature the layers import in one direction: what each layer may import from its own
 * feature. A helper (texts, a policy, a pure function) is at the bottom, the entries at the top.
 * A transformer reads a repository's row type only (the rule on transformers below).
 */
const FEATURE_LAYER_IMPORTS: Readonly<Record<FeatureRole, readonly FeatureRole[]>> = {
    helper: ['helper'],
    repository: ['helper', 'repository'],
    transformer: ['helper', 'repository', 'transformer'],
    service: ['helper', 'repository', 'transformer', 'service'],
    controller: ['helper', 'service', 'controller'],
    routes: ['helper', 'controller'],
    jobs: ['helper', 'service'],
    index: ['helper', 'service'],
}

// app/shared/<domain>/ (docs/plan/backend-app-vendor-split.md, step E): the code several features
// share, one folder per domain (subfolders included), its layers named by suffix as in a feature.
// It has no index.ts: a feature imports the file it needs. The layer order of a feature holds
// inside a domain.
const SHARED = /^app\/shared\/([^/]+)\//
const sharedDomainOf = (path: string): string | undefined => SHARED.exec(path)?.[1]
/**
 * Files of app/shared that act as services without the `-service.ts` suffix (they came from
 * app/services in steps E1 and E2, where the folder named the layer). Held to the rules of a service; the
 * list only shrinks: renaming one to `*-service.ts` removes its entry.
 */
const SHARED_UNSUFFIXED_SERVICES: readonly string[] = [
    'app/shared/audit/audit-actor.ts',
    'app/shared/auth/auth-success.ts',
    'app/shared/auth/enforce-throttle.ts',
    'app/shared/auth/mfa/mfa-account.ts',
    'app/shared/auth/mfa/privileged-actor.ts',
    'app/shared/auth/mfa/require-proof.ts',
    'app/shared/auth/new-sign-in-notice.ts',
    'app/shared/auth/one-time-token.ts',
    'app/shared/auth/session-guard.ts',
    'app/shared/auth/session-token-check.ts',
    'app/shared/auth/sign-in-capability.ts',
    'app/shared/auth/ws-session-revocation.ts',
    'app/shared/db/transaction-result.ts',
]
/** The layer of a file by its name alone (featureRoleOf, without the feature folder). */
const roleBySuffix = (path: string): FeatureRole => {
    if (path.endsWith('/index.ts')) return 'index'
    if (/\/(ws-)?routes\.ts$/.test(path)) return 'routes'
    if (path.endsWith('/jobs.ts')) return 'jobs'
    if (path.endsWith('-controller.ts')) return 'controller'
    if (path.endsWith('-service.ts')) return 'service'
    if (path.endsWith('-transformer.ts')) return 'transformer'
    if (path.endsWith('-repository.ts')) return 'repository'
    return 'helper'
}
const sharedRoleOf = (path: string): FeatureRole =>
    SHARED_UNSUFFIXED_SERVICES.includes(path) ? 'service' : roleBySuffix(path)
const isSharedAs =
    (role: FeatureRole) =>
    (path: string): boolean =>
        sharedDomainOf(path) !== undefined && sharedRoleOf(path) === role
/**
 * app/realtime (step F): the WebSocket side of the application, the coordinator, the registry,
 * presence and the admin channel, in one folder. Its `*-service.ts` files are services; the rest
 * is transport, held to the rules of an answer layer (no repository, no database module).
 */
const isRealtime = (path: string): boolean => path.startsWith('app/realtime/')
const isRealtimeTransport = (path: string): boolean =>
    isRealtime(path) && roleBySuffix(path) !== 'service'
/** A service outside the features: a service of app/shared, app/realtime or a module. */
const isAppService = (path: string): boolean =>
    isSharedAs('service')(path) ||
    (isRealtime(path) && roleBySuffix(path) === 'service') ||
    (/^app\/modules\/[^/]+\//.test(path) && roleBySuffix(path) === 'service')

// The database helpers that repositories and services share: the transaction and the executor
// types (transaction.ts), the reading of PostgreSQL error codes (db-errors.ts) and the database
// clock (db-clock.ts). They live next to the client in database/, are imported by their own path
// and are held to the rules of a repository: the layers that may not import a repository (answer
// layers, the scheduler, feature helpers, a transformer at run time) do not import them either.
const DATABASE_HELPERS: readonly string[] = [
    'database/transaction.ts',
    'database/db-errors.ts',
    'database/db-clock.ts',
]
const isDatabaseHelper = (path: string): boolean => DATABASE_HELPERS.includes(path)
/**
 * A file of an optional module (app/modules/<name>/, subfolders included), its layer named by
 * suffix as in a feature: `*-repository.ts` (app/modules/ai/usage/llm-usage-repository.ts), and
 * the entries the assembly points take (`routes.ts`, `ws-routes.ts`, `jobs.ts`).
 */
const isModuleFile = (path: string): boolean => /^app\/modules\/[^/]+\//.test(path)
const isModuleRepository = (path: string): boolean =>
    isModuleFile(path) && roleBySuffix(path) === 'repository'
/** The answer layers of a module: its route files, its jobs and any controller. */
const isModuleAnswerLayer = (path: string): boolean =>
    isModuleFile(path) &&
    (/^app\/modules\/[^/]+\/(routes|ws-routes|jobs)\.ts$/.test(path) ||
        roleBySuffix(path) === 'controller')
/**
 * A seed of a module: the entry of the `seed` slot (seed.ts) and the data it reads (seed-*.ts). It
 * writes the module tables through the client the seed runner hands it, so it reads the tables.
 */
const isModuleSeed = (path: string): boolean =>
    /^app\/modules\/[^/]+\/seed(-[^/]+)?\.ts$/.test(path)
/** A file of a module whose name names no layer (an adapter, a provider, a plan), seeds aside. */
const isModuleHelper = (path: string): boolean =>
    isModuleFile(path) && roleBySuffix(path) === 'helper' && !isModuleSeed(path)
/** A transformer anywhere in app/ (a feature, app/shared, app/realtime, a module): its suffix. */
const isTransformerFile = (path: string): boolean =>
    path.startsWith('app/') && roleBySuffix(path) === 'transformer'
/** A repository or a database helper: what only services and repositories reach. */
const isRepositoryFile = (path: string): boolean =>
    isFeatureRepository(path) ||
    isSharedAs('repository')(path) ||
    isModuleRepository(path) ||
    isDatabaseHelper(path)

// Modules (documentation/backend/architecture.md, "Модулі"; documentation/backend/modules.md): an
// optional part of the application that the base code reaches only at its assembly points. The
// files of each module and the modules it requires come from its manifest,
// modules/<name>/module.json (checked against the tree by `make verify-modules`): its entries
// under packages/backend/src/, a folder ending with `/`, a file named in full. Tests are not in
// the graph, so test files are left out.
type ModuleName = string
interface ModuleManifest {
    readonly name: ModuleName
    readonly files: readonly string[]
    readonly requires: readonly ModuleName[]
    readonly slots: readonly { readonly file: string; readonly slot: string }[]
}
const BACKEND_SRC = 'packages/backend/src/'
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
            .filter((path) => path.startsWith(BACKEND_SRC))
            .map((path) => path.slice(BACKEND_SRC.length))
            .filter((path) => !/\.(spec|test)\.ts$/.test(path)),
    ]),
)
const MODULE_NAMES: readonly ModuleName[] = Object.keys(MODULE_FILES)
/**
 * The rule tests below take files of the `ai` and `support` modules as their samples; a project
 * without those modules skips them (the rules themselves still run over its whole tree).
 */
const HAS_SAMPLE_MODULES = ['ai', 'support'].every((name) => MODULE_NAMES.includes(name))
const ownedBy = (path: string, entry: string): boolean =>
    entry.endsWith('/') ? path.startsWith(entry) : path === entry
const moduleOf = (path: string): ModuleName | undefined =>
    MODULE_NAMES.find((name) => (MODULE_FILES[name] ?? []).some((entry) => ownedBy(path, entry)))
/** The modules a module may import, through their index.ts (and their tables) only. */
const MODULE_REQUIRES: Readonly<Record<ModuleName, readonly ModuleName[]>> = Object.fromEntries(
    MANIFESTS.map((manifest) => [manifest.name, manifest.requires]),
)
/**
 * The assembly points: the only base files that import a module. Each holds its named slots
 * (`// @module-slot <name>`) and takes from a module only that module's entry for its slot,
 * app/modules/<name>/<entry>.
 */
interface AssemblyPoint {
    readonly slots: readonly string[]
    readonly entry: string | ((to: string) => boolean)
}
const ASSEMBLY_POINTS: Readonly<Record<string, AssemblyPoint>> = {
    'app/http/http-routes.ts': { slots: ['routes'], entry: 'routes.ts' },
    'app/http/ws-routes.ts': { slots: ['ws-routes'], entry: 'ws-routes.ts' },
    'app/scheduler/jobs/index.ts': { slots: ['jobs'], entry: 'jobs.ts' },
    'app/queue/jobs/index.ts': { slots: ['queue-jobs'], entry: 'queue-jobs.ts' },
    // The early import of a module's instrumentation (`bootstrap`, first), and its startup.
    'index.ts': {
        slots: ['bootstrap', 'startup'],
        entry: (to) => /^app\/modules\/[^/]+\/(bootstrap|startup)\.ts$/.test(to),
    },
    'app/start/validate-runtime-config.ts': { slots: ['config'], entry: 'config.ts' },
    'scripts/seed/module-seeds.ts': { slots: ['seed'], entry: 'seed.ts' },
    'app/ports/index.ts': { slots: ['ports'], entry: 'ports.ts' },
    'app/start/error-reporters.ts': {
        slots: ['error-reporters'],
        entry: 'error-reporter.ts',
    },
}
/**
 * Known imports across modules outside the rule, each with the feature that removes it; the list
 * must shrink, never silently grow.
 */
interface ModuleException {
    readonly from: string
    readonly to: string
    readonly why: string
    readonly followUp: string
}
const KNOWN_MODULE_EXCEPTIONS: readonly ModuleException[] = []
const moduleBoundaryOffenders = (among: readonly ImportEdge[]): string[] =>
    among
        .filter((edge) => {
            const target = edge.to === undefined ? undefined : moduleOf(edge.to)
            if (target === undefined || edge.to === undefined) return false
            const source = moduleOf(edge.from)
            if (source === target) return false
            if (
                KNOWN_MODULE_EXCEPTIONS.some(
                    (exception) => exception.from === edge.from && exception.to === edge.to,
                )
            ) {
                return false
            }
            // Another module: only one it requires, only through its index.ts or its tables
            // (database/modules/<name>.ts: a seed of the requiring module writes into them).
            if (source !== undefined) {
                return !(
                    (MODULE_REQUIRES[source] ?? []).includes(target) &&
                    (edge.to === `app/modules/${target}/index.ts` ||
                        edge.to === `database/modules/${target}.ts`)
                )
            }
            // The base code: only an assembly point, only the module's entry of its slot.
            const point = ASSEMBLY_POINTS[edge.from]
            if (point === undefined) return true
            const { entry } = point
            return typeof entry === 'string'
                ? edge.to !== `app/modules/${target}/${entry}`
                : !entry(edge.to)
        })
        .map((edge) => `${edge.from} -> ${edge.specifier}`)

/**
 * The lines of an assembly point that import or export a module file and do not stand in a
 * block under an anchor (`// @module-imports` or `// @module-slot <name>`): a module is added and
 * removed as whole blocks under named anchors.
 */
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

// Runtime import cycles. Type-only edges are erased by the compiler and do not
// count. A cycle listed here is a known one, kept until its follow-up feature breaks it;
// the list must shrink, never silently grow.
interface CycleException {
    readonly files: readonly string[]
    readonly since: string
    readonly followUp: string
}
const KNOWN_CYCLES: readonly CycleException[] = []

// Tarjan's strongly connected components over the runtime graph.
const runtimeCycles = (): string[][] => {
    const graph = new Map<string, Set<string>>(files.map((file) => [file, new Set()]))
    for (const edge of edges) {
        if (edge.typeOnly || edge.to === undefined || !graph.has(edge.to)) continue
        graph.get(edge.from)?.add(edge.to)
    }
    const index = new Map<string, number>()
    const low = new Map<string, number>()
    const stack: string[] = []
    const onStack = new Set<string>()
    const components: string[][] = []
    let counter = 0
    const strongConnect = (node: string): void => {
        index.set(node, counter)
        low.set(node, counter)
        counter++
        stack.push(node)
        onStack.add(node)
        for (const next of graph.get(node) ?? []) {
            if (!index.has(next)) {
                strongConnect(next)
                low.set(node, Math.min(low.get(node) ?? 0, low.get(next) ?? 0))
            } else if (onStack.has(next)) {
                low.set(node, Math.min(low.get(node) ?? 0, index.get(next) ?? 0))
            }
        }
        if (low.get(node) !== index.get(node)) return
        const component: string[] = []
        let member: string | undefined
        do {
            member = stack.pop()
            if (member === undefined) break
            onStack.delete(member)
            component.push(member)
        } while (member !== node)
        if (component.length > 1 || graph.get(node)?.has(node) === true) {
            components.push(component.sort())
        }
    }
    for (const node of graph.keys()) if (!index.has(node)) strongConnect(node)
    return components.sort((a, b) => (a[0] ?? '').localeCompare(b[0] ?? ''))
}

describe('layering', () => {
    it('reads every import form and resolves aliases and relative paths to one file', () => {
        expect(files.length).toBeGreaterThan(100)
        // The core's declaration file is in the graph: a type it took from app/ would be an edge.
        expect(files).toContain('vendor/types/types.d.ts')
        const kinds = new Set<string>(edges.map((edge) => edge.kind))
        expect(['import', 'export', 'dynamic'].filter((kind) => !kinds.has(kind))).toEqual([])
        expect(edges.some((edge) => edge.typeOnly && edge.kind === 'import')).toBe(true)
        // A backend specifier that does not resolve would silently escape every rule.
        expect(
            edges
                .filter((edge) => /^(\.|#)/.test(edge.specifier) && edge.to === undefined)
                .map((edge) => `${edge.from} -> ${edge.specifier}`),
        ).toEqual([])
        // Negative control: both spellings of one module meet.
        expect(
            resolveFrom('app/scheduler/app-scheduler.ts', '#app/shared/user/user-repository.js'),
        ).toBe('app/shared/user/user-repository.ts')
        expect(
            resolveFrom('app/scheduler/app-scheduler.ts', '../shared/user/user-repository.js'),
        ).toBe('app/shared/user/user-repository.ts')
        expect(resolveFrom('app/features/health/readiness-service.ts', '#logger')).toBe(
            'vendor/utils/logger.ts',
        )
    })

    it('controllers, app/http and the realtime transport do not import repositories', () => {
        expect(
            offenders(
                (path) =>
                    path.startsWith('app/http/') ||
                    isRealtimeTransport(path) ||
                    isFeatureController(path) ||
                    isFeatureRoutes(path) ||
                    isFeatureJobs(path) ||
                    isModuleAnswerLayer(path),
                isRepositoryFile,
            ),
        ).toEqual([])
        // A module's repository is a repository: the one moved there in step E3 is classified as one
        // (a new repository of a module is too; the list is not pinned).
        const known = 'app/modules/ai/usage/llm-usage-repository.ts'
        expect(isModuleRepository(known)).toBe(true)
        expect(MODULE_NAMES.includes('ai') ? files.includes(known) : true).toBe(true)
    })

    it.runIf(HAS_SAMPLE_MODULES)(
        "names a module's job that imports its module's repository",
        () => {
            const job = 'app/modules/ai/jobs.ts'
            const { edges: found } = extractFromText(job, [
                "import { llmUsageRepository } from './usage/llm-usage-repository.js'",
            ])
            expect(found.map((edge) => edge.to)).toEqual([
                'app/modules/ai/usage/llm-usage-repository.ts',
            ])
            expect(offenders(isModuleAnswerLayer, isRepositoryFile, [...edges, ...found])).toEqual([
                `${job} -> ./usage/llm-usage-repository.js`,
            ])
        },
    )

    it('names a controller that opens a transaction', () => {
        const transaction: ImportEdge = {
            from: 'app/features/notifications/notification-controller.ts',
            to: 'database/transaction.ts',
            specifier: '#database/transaction.js',
            kind: 'import',
            typeOnly: false,
        }
        expect(offenders(isFeatureController, isRepositoryFile, [...edges, transaction])).toEqual([
            'app/features/notifications/notification-controller.ts -> #database/transaction.js',
        ])
    })

    it('the database helpers are where the rules look for them', () => {
        // A moved or renamed helper would leave the rules on it checking nothing.
        expect(DATABASE_HELPERS.filter((helper) => !files.includes(helper))).toEqual([])
    })

    // A service imports database/transaction.ts, which imports the client: the helpers re-export
    // nothing, so the client and the tables stay out of a service's reach (the rule below).
    const helperExportOffenders = (among: readonly ImportEdge[]): string[] =>
        among
            .filter((edge) => isDatabaseHelper(edge.from) && edge.kind === 'export')
            .map((edge) => `${edge.from} -> ${edge.specifier}`)

    it('the database helpers re-export nothing', () => {
        expect(helperExportOffenders(edges)).toEqual([])
    })

    it('names a database helper that hands out the client', () => {
        const helper = 'database/transaction.ts'
        const relay = extractFromText(helper, ["import { db } from './db.js'", 'export { db }'])
        expect(helperExportOffenders(relay.edges)).toEqual([`${helper} -> ./db.js`])
    })

    it('the audit-events repository only inserts, lists and purges', async () => {
        const { auditEventsRepository } =
            await import('#app/shared/audit/audit-events-repository.js')
        expect(Object.keys(auditEventsRepository).sort()).toEqual([
            'countPurgeable',
            'insert',
            'list',
            'purgeBatch',
        ])
    })

    it('repositories do not log', () => {
        expect(offenders(isRepositoryFile, (to) => /(^|\/)logger\.ts$/.test(to))).toEqual([])
    })

    // Jobs call services, as controllers do. The engine (vendor/scheduler) imports nothing of app/
    // at all (core boundary); the database helpers of database/ are repository files here too.
    it('the scheduler does not import repositories', () => {
        const isScheduler = (path: string): boolean =>
            path.startsWith('app/scheduler/') || path.startsWith('vendor/scheduler/')
        expect(files.filter((path) => path.startsWith('vendor/scheduler/'))).not.toEqual([])
        expect(
            edges
                .filter(
                    (edge) =>
                        isScheduler(edge.from) &&
                        edge.to !== undefined &&
                        isRepositoryFile(edge.to),
                )
                .map((edge) => `${edge.from} -> ${edge.specifier}`),
        ).toEqual([])
    })

    it('readiness does not depend on the scheduler', () => {
        const readiness = 'app/features/health/readiness-service.ts'
        // A moved file would leave the rule checking nothing.
        expect(files).toContain(readiness)
        expect(
            offenders(
                (path) => path === readiness,
                (to) => to.startsWith('app/scheduler/') || to.startsWith('vendor/scheduler/'),
            ),
        ).toEqual([])
    })

    // The tables (database/schema.ts, the module tables of database/modules/), the relations and
    // the client (Redis is not a row store: its keys are read through services).
    const isDatabaseModule = (to: string): boolean =>
        to === 'database/schema.ts' ||
        to === 'database/relations.ts' ||
        to === 'database/db.ts' ||
        /^database\/modules\/[^/]+\.ts$/.test(to)
    const isAnyService = (path: string): boolean => isAppService(path) || isFeatureService(path)

    it('services do not query the database directly', () => {
        expect(offenders(isAnyService, isDatabaseModule)).toEqual([])
    })

    // The sample reads the tables of the push module: a project without it skips it.
    it.runIf(MODULE_NAMES.includes('push'))(
        'names a service that reads the tables of a module',
        () => {
            const service = 'app/features/notifications/notification-service.ts'
            const { edges: found } = extractFromText(service, [
                "import type { pushSubscriptions } from '#database/modules/push.js'",
            ])
            expect(found.map((edge) => edge.to)).toEqual(['database/modules/push.ts'])
            expect(offenders(isAnyService, isDatabaseModule, [...edges, ...found])).toEqual([
                `${service} -> #database/modules/push.js`,
            ])
        },
    )

    // A database row (`typeof table.$inferSelect`) reaches an answer only through a transformer.
    // The layers that build the answer never see the database module, not even its types; a row
    // type from a repository is closed to them by the rule on repositories above. `shared` cannot
    // import the backend at all (it is not one of its dependencies).
    const isAnswerLayer = (path: string): boolean =>
        path.startsWith('app/http/') ||
        isRealtimeTransport(path) ||
        isFeatureController(path) ||
        isFeatureRoutes(path) ||
        isFeatureJobs(path) ||
        isModuleAnswerLayer(path)

    it('controllers, routes and routing do not import the database modules', () => {
        expect(offenders(isAnswerLayer, isDatabaseModule)).toEqual([])
    })

    it('names a row type leaking into a controller', () => {
        const leak: ImportEdge = {
            from: 'app/features/notifications/notification-controller.ts',
            to: 'database/schema.ts',
            specifier: '#database/schema.js',
            kind: 'import',
            typeOnly: true,
        }
        expect(offenders(isAnswerLayer, isDatabaseModule, [...edges, leak])).toEqual([
            'app/features/notifications/notification-controller.ts -> #database/schema.js',
        ])
    })

    it.runIf(HAS_SAMPLE_MODULES)(
        "names a module's answer layer that reads the database or a module's tables",
        () => {
            const job = 'app/modules/ai/jobs.ts'
            const routes = 'app/modules/support/routes.ts'
            const found = [
                ...extractFromText(job, ["import { db } from '#database/db.js'"]).edges,
                ...extractFromText(routes, [
                    "import type { supportChatHistory } from '#database/modules/support.js'",
                ]).edges,
            ]
            expect(found.map((edge) => edge.to)).toEqual([
                'database/db.ts',
                'database/modules/support.ts',
            ])
            expect(offenders(isAnswerLayer, isDatabaseModule, [...edges, ...found])).toEqual([
                `${job} -> #database/db.js`,
                `${routes} -> #database/modules/support.js`,
            ])
        },
    )

    // A transformer is a pure function of a row: it reads the row type of a repository and
    // calls nothing. Any service and the database modules: not even as types (as the layer order
    // says); a repository: its row type only, never at run time.
    const transformerOffenders = (among: readonly ImportEdge[]): string[] => [
        ...offenders(
            isTransformerFile,
            (to) => isAppService(to) || isFeatureService(to) || isDatabaseModule(to),
            among,
        ),
        ...among
            .filter(
                (edge) =>
                    isTransformerFile(edge.from) &&
                    edge.to !== undefined &&
                    isRepositoryFile(edge.to) &&
                    !edge.typeOnly,
            )
            .map((edge) => `${edge.from} -> ${edge.specifier}`),
    ]

    it('transformers import no service and no repository at run time', () => {
        expect(files.filter(isTransformerFile)).not.toEqual([])
        expect(transformerOffenders(edges)).toEqual([])
    })

    // The samples name files of the ai module: a project without it skips them.
    it.runIf(HAS_SAMPLE_MODULES)(
        'names a transformer of a feature, app/shared or a module that calls a service, a repository or the tables',
        () => {
            const feature = 'app/features/notifications/notification-transformer.ts'
            const shared = 'app/shared/user/user-transformer.ts'
            const module = 'app/modules/ai/usage/llm-usage-transformer.ts'
            const found = [
                ...extractFromText(feature, [
                    "import { notificationService } from './notification-service.js'",
                    // Not even a type of a service.
                    "import type { NotificationService } from './notification-service.js'",
                ]).edges,
                ...extractFromText(shared, [
                    "import { usersRepository } from './user-repository.js'",
                    // A row type of a repository is allowed.
                    "import type { UserRow } from './user-repository.js'",
                ]).edges,
                ...extractFromText(module, [
                    "import type { llmTextUsage } from '#database/modules/ai.js'",
                    "import type { LlmUsageService } from './llm-usage-service.js'",
                ]).edges,
            ]
            expect(found.filter((edge) => edge.to === undefined)).toEqual([])
            expect(transformerOffenders([...edges, ...found]).sort()).toEqual(
                [
                    `${feature} -> ./notification-service.js`,
                    `${feature} -> ./notification-service.js`,
                    `${shared} -> ./user-repository.js`,
                    `${module} -> #database/modules/ai.js`,
                    `${module} -> ./llm-usage-service.js`,
                ].sort(),
            )
        },
    )

    // A feature is entered through its index.ts; the registries take its other entries,
    // http-routes.ts its routes.ts, ws-routes.ts its ws-routes.ts and the job registry its jobs.ts
    // (for a feature of a module, the module's routes.ts, ws-routes.ts and jobs.ts in their
    // place), so a service that calls a feature loads neither its HTTP nor its WS layer nor its
    // jobs.
    // Inside the feature its files import each other freely; tests are left out of the graph.
    const FEATURE_ROUTE_TABLE = 'app/http/http-routes.ts'
    const FEATURE_WS_ROUTE_TABLE = 'app/http/ws-routes.ts'
    const FEATURE_JOB_REGISTRY = 'app/scheduler/jobs/index.ts'
    const featureBoundaryOffenders = (among: readonly ImportEdge[]): string[] =>
        among
            .filter((edge) => {
                const target = edge.to === undefined ? undefined : featureOf(edge.to)
                if (target === undefined || featureOf(edge.from) === target) return false
                if (edge.to === `app/features/${target}/index.ts`) return false
                const to = edge.to ?? ''
                if (edge.from === FEATURE_ROUTE_TABLE && isFeatureHttpRoutes(to)) return false
                if (edge.from === FEATURE_WS_ROUTE_TABLE && isFeatureWsRoutes(to)) return false
                if (edge.from === FEATURE_JOB_REGISTRY && isFeatureJobs(to)) return false
                // A module's entry of a slot registers the features of its own module.
                const module = moduleOf(edge.from)
                if (module !== undefined && moduleOf(to) === module) {
                    const slotEntry = edge.from.slice(`app/modules/${module}/`.length)
                    if (slotEntry === 'routes.ts' && isFeatureHttpRoutes(to)) return false
                    if (slotEntry === 'ws-routes.ts' && isFeatureWsRoutes(to)) return false
                    if (slotEntry === 'jobs.ts' && isFeatureJobs(to)) return false
                }
                return true
            })
            .map((edge) => `${edge.from} -> ${edge.specifier}`)

    it('outside a feature, only its index.ts is imported (routes.ts, ws-routes.ts and jobs.ts by their registries)', () => {
        expect(edges.some((edge) => edge.to?.startsWith('app/features/') === true)).toBe(true)
        expect(
            edges.some(
                (edge) => edge.from === FEATURE_WS_ROUTE_TABLE && isFeatureWsRoutes(edge.to ?? ''),
            ),
        ).toBe(true)
        expect(featureBoundaryOffenders(edges)).toEqual([])
    })

    it('names an import into a feature that bypasses its index.ts', () => {
        const bypass: ImportEdge = {
            from: 'app/features/auth/auth-service.ts',
            to: 'app/features/notifications/notification-service.ts',
            specifier: '#app/features/notifications/notification-service.js',
            kind: 'import',
            typeOnly: true,
        }
        const routesElsewhere: ImportEdge = {
            from: FEATURE_JOB_REGISTRY,
            to: 'app/features/notifications/routes.ts',
            specifier: '#app/features/notifications/routes.js',
            kind: 'import',
            typeOnly: false,
        }
        const jobsElsewhere: ImportEdge = {
            from: FEATURE_ROUTE_TABLE,
            to: 'app/features/notifications/jobs.ts',
            specifier: '#app/features/notifications/jobs.js',
            kind: 'import',
            typeOnly: false,
        }
        // Each route table takes the route file of its own transport only.
        const wsRoutesInHttpTable: ImportEdge = {
            from: FEATURE_ROUTE_TABLE,
            to: 'app/features/support/ws-routes.ts',
            specifier: '#app/features/support/ws-routes.js',
            kind: 'import',
            typeOnly: false,
        }
        const httpRoutesInWsTable: ImportEdge = {
            from: FEATURE_WS_ROUTE_TABLE,
            to: 'app/features/support/routes.ts',
            specifier: '#app/features/support/routes.js',
            kind: 'import',
            typeOnly: false,
        }
        const wsRoutesElsewhere: ImportEdge = {
            from: 'app/features/auth/auth-service.ts',
            to: 'app/features/support/ws-routes.ts',
            specifier: '#app/features/support/ws-routes.js',
            kind: 'import',
            typeOnly: true,
        }
        // A module's entry registers the routes of its own features only.
        const routesOfAnotherModule: ImportEdge = {
            from: 'app/modules/ai/routes.ts',
            to: 'app/features/support/routes.ts',
            specifier: '#app/features/support/routes.js',
            kind: 'import',
            typeOnly: false,
        }
        expect(
            featureBoundaryOffenders([
                ...edges,
                bypass,
                routesElsewhere,
                jobsElsewhere,
                wsRoutesInHttpTable,
                httpRoutesInWsTable,
                wsRoutesElsewhere,
                routesOfAnotherModule,
            ]),
        ).toEqual([
            'app/features/auth/auth-service.ts -> #app/features/notifications/notification-service.js',
            `${FEATURE_JOB_REGISTRY} -> #app/features/notifications/routes.js`,
            `${FEATURE_ROUTE_TABLE} -> #app/features/notifications/jobs.js`,
            `${FEATURE_ROUTE_TABLE} -> #app/features/support/ws-routes.js`,
            `${FEATURE_WS_ROUTE_TABLE} -> #app/features/support/routes.js`,
            'app/features/auth/auth-service.ts -> #app/features/support/ws-routes.js',
            'app/modules/ai/routes.ts -> #app/features/support/routes.js',
        ])
    })

    // The public surface of a feature is its services and their types: never a repository, the
    // controller or the routes (those reach http-routes.ts through routes.ts, ws-routes.ts through
    // ws-routes.ts).
    it("a feature's index.ts exports no repository, controller, transformer, routes or jobs", () => {
        expect(
            edges
                .filter(
                    (edge) =>
                        /^app\/features\/[^/]+\/index\.ts$/.test(edge.from) &&
                        edge.to !== undefined &&
                        (isFeatureRepository(edge.to) ||
                            isFeatureController(edge.to) ||
                            isFeatureTransformer(edge.to) ||
                            isFeatureRoutes(edge.to) ||
                            isFeatureJobs(edge.to)),
                )
                .map((edge) => `${edge.from} -> ${edge.specifier}`),
        ).toEqual([])
    })

    // A feature's files are only one domain's: no controller of app/shared. The helpers every
    // controller shares (app/shared/errors: mapControllerError; app/shared/http) are no controllers.
    it('feature files import no controller outside their feature', () => {
        expect(
            offenders((path) => featureOf(path) !== undefined, isSharedAs('controller')),
        ).toEqual([])
    })

    const featureLayerEdgeCount = (): number =>
        edges.filter(
            (edge) =>
                featureOf(edge.from) !== undefined &&
                edge.to !== undefined &&
                featureOf(edge.to) === featureOf(edge.from),
        ).length

    const layerOrderOffenders = (among: readonly ImportEdge[]): string[] =>
        among
            .filter((edge) => {
                const feature = featureOf(edge.from)
                if (feature === undefined || edge.to === undefined) return false
                if (featureOf(edge.to) !== feature) return false
                const from = featureRoleOf(edge.from)
                return !FEATURE_LAYER_IMPORTS[from].includes(featureRoleOf(edge.to))
            })
            .map(
                (edge) =>
                    `${edge.from} (${featureRoleOf(edge.from)}) -> ${edge.specifier} (${featureRoleOf(edge.to ?? '')})`,
            )

    it('inside a feature, the layers import in one direction only', () => {
        expect(featureLayerEdgeCount()).toBeGreaterThan(0)
        expect(layerOrderOffenders(edges)).toEqual([])
    })

    it('names a layer of a feature that imports a layer above it', () => {
        const upward: ImportEdge = {
            from: 'app/features/notifications/notification-service.ts',
            to: 'app/features/notifications/notification-controller.ts',
            specifier: './notification-controller.js',
            kind: 'import',
            typeOnly: true,
        }
        // A WS route file is a routes layer: it calls a controller, never a service.
        const wsRoutesToService: ImportEdge = {
            from: 'app/features/support/ws-routes.ts',
            to: 'app/features/support/support-service.ts',
            specifier: './support-service.js',
            kind: 'import',
            typeOnly: false,
        }
        expect(layerOrderOffenders([...edges, upward, wsRoutesToService])).toEqual([
            'app/features/notifications/notification-service.ts (service) -> ./notification-controller.js (controller)',
            'app/features/support/ws-routes.ts (routes) -> ./support-service.js (service)',
        ])
    })

    // A file whose name names no layer is held to the strictest rule: it reaches neither the
    // database nor a repository, so a repository named off-convention (`notes-store.ts`) fails
    // here instead of escaping the repository rules.
    const helperOffenders = (among: readonly ImportEdge[]): string[] =>
        among
            .filter(
                (edge) =>
                    featureOf(edge.from) !== undefined &&
                    featureRoleOf(edge.from) === 'helper' &&
                    edge.to !== undefined &&
                    (isDatabaseModule(edge.to) || isRepositoryFile(edge.to)),
            )
            .map((edge) => `${edge.from} -> ${edge.specifier}`)

    it('a feature file without a layer in its name reaches no database and no repository', () => {
        expect(helperOffenders(edges)).toEqual([])
    })

    const sharedLayerOffenders = (among: readonly ImportEdge[]): string[] =>
        among
            .filter((edge) => {
                const domain = sharedDomainOf(edge.from)
                if (domain === undefined || edge.to === undefined) return false
                if (sharedDomainOf(edge.to) !== domain) return false
                return !FEATURE_LAYER_IMPORTS[sharedRoleOf(edge.from)].includes(
                    sharedRoleOf(edge.to),
                )
            })
            .map(
                (edge) =>
                    `${edge.from} (${sharedRoleOf(edge.from)}) -> ${edge.specifier} (${sharedRoleOf(edge.to ?? '')})`,
            )
    const sharedHelperOffenders = (among: readonly ImportEdge[]): string[] =>
        among
            .filter(
                (edge) =>
                    sharedDomainOf(edge.from) !== undefined &&
                    sharedRoleOf(edge.from) === 'helper' &&
                    edge.to !== undefined &&
                    (isDatabaseModule(edge.to) || isRepositoryFile(edge.to)),
            )
            .map((edge) => `${edge.from} -> ${edge.specifier}`)

    it('inside a domain of app/shared, the layers import in one direction, and a file without a layer reaches no database', () => {
        expect(files.some((path) => sharedDomainOf(path) !== undefined)).toBe(true)
        expect(sharedLayerOffenders(edges)).toEqual([])
        expect(sharedHelperOffenders(edges)).toEqual([])
        // A stale entry (renamed, moved, or given its suffix) would hide a new file.
        expect(
            SHARED_UNSUFFIXED_SERVICES.filter(
                (path) => !files.includes(path) || roleBySuffix(path) !== 'helper',
            ),
        ).toEqual([])
    })

    it('names a layer of app/shared that imports a layer above it, and a helper that reaches a repository', () => {
        const upward: ImportEdge = {
            from: 'app/shared/auth/token-repository.ts',
            to: 'app/shared/auth/auth-throttle-service.ts',
            specifier: './auth-throttle-service.js',
            kind: 'import',
            typeOnly: false,
        }
        const helperToRepository: ImportEdge = {
            from: 'app/shared/auth/auth-normalize.ts',
            to: 'app/shared/auth/token-repository.ts',
            specifier: './token-repository.js',
            kind: 'import',
            typeOnly: true,
        }
        expect(sharedLayerOffenders([...edges, upward, helperToRepository])).toEqual([
            'app/shared/auth/token-repository.ts (repository) -> ./auth-throttle-service.js (service)',
            'app/shared/auth/auth-normalize.ts (helper) -> ./token-repository.js (repository)',
        ])
        expect(sharedHelperOffenders([...edges, helperToRepository])).toEqual([
            'app/shared/auth/auth-normalize.ts -> ./token-repository.js',
        ])
    })

    // A file of a module whose name names no layer is held to the rule of a feature helper: no
    // database module, no repository. A module's seeds write its tables and are left out.
    const moduleHelperOffenders = (among: readonly ImportEdge[]): string[] =>
        offenders(isModuleHelper, (to) => isDatabaseModule(to) || isRepositoryFile(to), among)

    it('a module file without a layer in its name reaches no database and no repository', () => {
        expect(moduleHelperOffenders(edges)).toEqual([])
    })

    it.runIf(HAS_SAMPLE_MODULES)(
        'names a module helper that reaches a repository or the tables, and lets a seed write them',
        () => {
            const helper = 'app/modules/ai/usage/usage-audit.ts'
            const adapter = 'app/modules/ai/adapters/openai-text-adapter.ts'
            const seed = 'app/modules/support/seed.ts'
            const found = [
                ...extractFromText(helper, [
                    "import { llmUsageRepository } from './llm-usage-repository.js'",
                ]).edges,
                ...extractFromText(adapter, [
                    "import type { llmTextUsage } from '#database/modules/ai.js'",
                ]).edges,
                ...extractFromText(seed, [
                    "import { llmSystemPrompts } from '#database/modules/ai.js'",
                ]).edges,
            ]
            expect(found.filter((edge) => edge.to === undefined)).toEqual([])
            expect(isModuleSeed(seed)).toBe(true)
            expect(isModuleSeed('app/modules/support/seed-prompts.ts')).toBe(true)
            expect(moduleHelperOffenders([...edges, ...found])).toEqual([
                `${helper} -> ./llm-usage-repository.js`,
                `${adapter} -> #database/modules/ai.js`,
            ])
        },
    )

    // An optional module is reached only at an assembly point (the module boundary below); the
    // shared code is never one.
    it('app/shared imports no optional module', () => {
        expect(
            offenders(
                (path) => sharedDomainOf(path) !== undefined,
                (to) => to.startsWith('app/modules/'),
            ),
        ).toEqual([])
    })

    it('names a repository of a feature named without the -repository suffix', () => {
        const store: ImportEdge = {
            from: 'app/features/notifications/notification-store.ts',
            to: 'database/db.ts',
            specifier: '#database/db.js',
            kind: 'import',
            typeOnly: false,
        }
        expect(helperOffenders([...edges, store])).toEqual([
            'app/features/notifications/notification-store.ts -> #database/db.js',
        ])
    })

    // Across features the same order holds. Another feature is entered through its index.ts, and
    // an import of it takes the layer of what it takes: each name is followed through the index's
    // `export … from` lines to the file that declares it, and the role of that file (its name, as
    // inside a feature) must be one the importer may import. A name the index does not re-export
    // by name, and a whole-module import (namespace, side effect, dynamic, `typeof import`),
    // reach every file the index imports. So a helper never takes a FEATURE's service through its
    // index; a service or a controller may. The file reached is also held to the rules of a direct
    // import (reachedEdges below): a transformer reaches no database module and no repository at
    // run time, a controller no repository, through an index as directly.
    // Scope: the walk follows index.ts files only. A file outside the features that an index
    // re-exports is classified by its folder and not followed further, and a feature helper's
    // direct imports of the services of app/shared are not restricted here (a follow-up of feat-390).
    const isFeatureIndex = (path: string): boolean => /^app\/features\/[^/]+\/index\.ts$/.test(path)
    // A file outside the features that an index re-exports is held to the role of its folder.
    const roleReached = (path: string): FeatureRole => {
        if (featureOf(path) !== undefined) return featureRoleOf(path)
        if (isRepositoryFile(path) || isDatabaseModule(path)) return 'repository'
        return isAppService(path) ? 'service' : 'helper'
    }
    // A file reached through an index; type-only when any line on the way is (`export type`).
    interface Reached {
        readonly file: string
        readonly typeOnly: boolean
    }
    const filesThroughIndex = (
        among: readonly ImportEdge[],
        index: string,
        name: string | undefined,
        seen: ReadonlySet<string> = new Set(),
    ): Reached[] => {
        if (seen.has(index)) return []
        const visited = new Set([...seen, index])
        const out = among.filter((edge) => edge.from === index && edge.to !== undefined)
        const byName =
            name === undefined
                ? undefined
                : out
                      .filter((edge) => edge.kind === 'export')
                      .flatMap((edge) =>
                          (edge.bindings ?? [])
                              .filter((binding) => binding.local === name)
                              .map((binding) => ({ edge, imported: binding.imported })),
                      )[0]
        const via =
            byName === undefined ? out.map((edge) => ({ edge, imported: undefined })) : [byName]
        return via.flatMap(({ edge, imported }): Reached[] => {
            const to = edge.to ?? ''
            if (!isFeatureIndex(to)) return [{ file: to, typeOnly: edge.typeOnly }]
            return filesThroughIndex(among, to, imported, visited).map((reached) => ({
                file: reached.file,
                typeOnly: reached.typeOnly || edge.typeOnly,
            }))
        })
    }
    const isCrossFeatureIndexEdge = (edge: ImportEdge): boolean =>
        featureOf(edge.from) !== undefined &&
        edge.to !== undefined &&
        isFeatureIndex(edge.to) &&
        featureOf(edge.to) !== featureOf(edge.from)

    const crossFeatureLayerOffenders = (among: readonly ImportEdge[]): string[] =>
        among.filter(isCrossFeatureIndexEdge).flatMap((edge) => {
            const from = featureRoleOf(edge.from)
            const names: readonly (string | undefined)[] = edge.bindings?.map(
                (binding) => binding.imported,
            ) ?? [undefined]
            return names.flatMap((name) => {
                const above = [
                    ...new Set(
                        filesThroughIndex(among, edge.to ?? '', name).map((reached) =>
                            roleReached(reached.file),
                        ),
                    ),
                ].filter((role) => !FEATURE_LAYER_IMPORTS[from].includes(role))
                if (above.length === 0) return []
                const taken = name === undefined ? '' : ` { ${name} }`
                return [`${edge.from} (${from}) -> ${edge.specifier}${taken} (${above.join(', ')})`]
            })
        })

    // Each cross-feature import as the direct edges it amounts to: one per file it reaches, from
    // the importer, type-only when the import or a line on the way is.
    const reachedEdges = (among: readonly ImportEdge[]): ImportEdge[] =>
        among.filter(isCrossFeatureIndexEdge).flatMap((edge) =>
            (edge.bindings?.map((binding) => binding.imported) ?? [undefined]).flatMap((name) =>
                filesThroughIndex(among, edge.to ?? '', name).map((reached): ImportEdge => ({
                    from: edge.from,
                    to: reached.file,
                    specifier: `${edge.specifier}${name === undefined ? '' : ` { ${name} }`} => ${reached.file}`,
                    kind: edge.kind,
                    typeOnly: edge.typeOnly || reached.typeOnly,
                })),
            ),
        )

    // The rules on direct imports above that a feature file can break through another
    // feature's index: no repository in the answer layers, no database client or tables in a
    // service, a pure transformer, a helper without database and repositories.
    const directRuleOffenders = (among: readonly ImportEdge[]): string[] => [
        ...offenders(isAnswerLayer, (to) => isRepositoryFile(to) || isDatabaseModule(to), among),
        ...offenders(isAnyService, isDatabaseModule, among),
        ...transformerOffenders(among),
        ...helperOffenders(among),
    ]

    // A module's index.ts relays the names of its module (another module imports nothing else of
    // it): an import of it by a feature counts as the imports of what it relays, so an import of
    // another feature's index.ts through it is held to the rules below as a direct one.
    const isModuleIndex = (path: string): boolean => /^app\/modules\/[^/]+\/index\.ts$/.test(path)
    const throughModuleIndexes = (among: readonly ImportEdge[]): ImportEdge[] =>
        among.flatMap((edge): ImportEdge[] => {
            const index = edge.to
            if (
                index === undefined ||
                !isModuleIndex(index) ||
                featureOf(edge.from) === undefined
            ) {
                return [edge]
            }
            const relays = among.filter(
                (out) => out.from === index && out.kind === 'export' && out.to !== undefined,
            )
            const relayed = (out: ImportEdge, binding?: ImportBinding): ImportEdge => ({
                ...edge,
                to: out.to,
                specifier: `${edge.specifier}${binding === undefined ? '' : ` { ${binding.local} }`} => ${out.specifier}`,
                typeOnly: edge.typeOnly || out.typeOnly,
                bindings:
                    binding === undefined
                        ? out.bindings
                        : [{ imported: binding.imported, local: binding.local }],
            })
            if (edge.bindings === undefined) return relays.map((out) => relayed(out))
            return edge.bindings.flatMap((taken) =>
                relays.flatMap((out) =>
                    (out.bindings ?? [])
                        .filter((binding) => binding.local === taken.imported)
                        .map((binding) => relayed(out, binding)),
                ),
            )
        })

    // An import through a module's index.ts is followed too (`support` takes `ai` so).
    it.runIf(HAS_SAMPLE_MODULES)("an import through a module's index.ts is a crossing", () => {
        const crossing = throughModuleIndexes(edges).filter(isCrossFeatureIndexEdge)
        expect(crossing.some((edge) => edge.specifier.startsWith('#app/modules/'))).toBe(true)
    })

    it("across features, an import of another feature's index.ts keeps the layer order", () => {
        const viaModules = throughModuleIndexes(edges)
        const crossing = viaModules.filter(isCrossFeatureIndexEdge)
        expect(crossing.length).toBeGreaterThan(0)
        // Every crossing is followed to files; an index that led nowhere would pass anything.
        expect(
            crossing
                .flatMap((edge) =>
                    (edge.bindings ?? [{ imported: undefined }]).map((binding) => ({
                        edge,
                        files: filesThroughIndex(viaModules, edge.to ?? '', binding.imported),
                    })),
                )
                .filter(({ files: reached }) => reached.length === 0)
                .map(({ edge }) => `${edge.from} -> ${edge.specifier}`),
        ).toEqual([])
        expect(crossFeatureLayerOffenders(viaModules)).toEqual([])
        expect(directRuleOffenders(reachedEdges(viaModules))).toEqual([])
    })

    // The public surface of a feature is its own services: an index that handed out a shared
    // repository or the database client would let a layer reach them past the rules above.
    // A module's index.ts (isModuleIndex above), the one way into it from another module, hands
    // out no store either.
    const indexStoreOffenders = (among: readonly ImportEdge[]): string[] =>
        among
            .filter(
                (edge) =>
                    (isFeatureIndex(edge.from) || isModuleIndex(edge.from)) &&
                    edge.to !== undefined &&
                    (isRepositoryFile(edge.to) || isDatabaseModule(edge.to)),
            )
            .map((edge) => `${edge.from} -> ${edge.specifier}`)

    it("a feature's or a module's index.ts re-exports no repository and no database module", () => {
        expect(indexStoreOffenders(edges)).toEqual([])
    })

    // The sample is the index of the ai module: a project without it skips it.
    it.runIf(HAS_SAMPLE_MODULES)(
        "names a module's index.ts that re-exports its repository or tables",
        () => {
            const index = 'app/modules/ai/index.ts'
            const found = extractFromText(index, [
                "export { llmUsageRepository } from './usage/llm-usage-repository.js'",
                "export { llmTextUsage } from '#database/modules/ai.js'",
            ]).edges
            expect(found.map((edge) => edge.to)).toEqual([
                'app/modules/ai/usage/llm-usage-repository.ts',
                'database/modules/ai.ts',
            ])
            expect(indexStoreOffenders([...edges, ...found])).toEqual([
                `${index} -> ./usage/llm-usage-repository.js`,
                `${index} -> #database/modules/ai.js`,
            ])
        },
    )

    it("names a store reached through another feature's index.ts", () => {
        const prompts = 'app/features/prompts/index.ts'
        const transformer = 'app/features/support/support-transformer.ts'
        const relayRepository: ImportEdge = {
            from: prompts,
            to: 'app/shared/user/user-repository.ts',
            specifier: '#app/shared/user/user-repository.js',
            kind: 'export',
            typeOnly: false,
            bindings: [
                { imported: 'usersRepository', local: 'usersRepository' },
                { imported: 'UserRow', local: 'UserRow' },
            ],
        }
        const relayDb: ImportEdge = {
            from: prompts,
            to: 'database/db.ts',
            specifier: '#database/db.js',
            kind: 'export',
            typeOnly: false,
            bindings: [{ imported: 'db', local: 'db' }],
        }
        const take = (name: string, typeOnly: boolean): ImportEdge => ({
            from: transformer,
            to: prompts,
            specifier: '#app/features/prompts/index.js',
            kind: 'import',
            typeOnly,
            bindings: [{ imported: name, local: name }],
        })
        const among = [
            ...edges,
            relayRepository,
            relayDb,
            take('usersRepository', false),
            // A row type of a repository is what a transformer may read, through an index too.
            take('UserRow', true),
            take('db', true),
        ]
        expect(indexStoreOffenders(among)).toEqual([
            `${prompts} -> #app/shared/user/user-repository.js`,
            `${prompts} -> #database/db.js`,
        ])
        expect(directRuleOffenders(reachedEdges(among))).toEqual([
            `${transformer} -> #app/features/prompts/index.js { db } => database/db.ts`,
            `${transformer} -> #app/features/prompts/index.js { usersRepository } => app/shared/user/user-repository.ts`,
        ])
    })

    // An `import()` of a computed specifier resolves to no file and would pass every rule.
    it('every dynamic import names its module with a string literal', () => {
        expect(nonLiteralImports.map((found) => `${found.from}: ${found.text}`)).toEqual([])
    })

    // src/test-support and src/architecture are left out of the build (tsconfig.build.json) and out
    // of this graph as importers, not as targets. A shipped file that reaches them by any form (a
    // type, a re-export, an `import()`) would put them in dist/ and load test code, and the
    // dev-only `typescript`, at run time.
    const testCodeOffenders = (among: readonly ImportEdge[]): string[] =>
        among
            .filter(
                (edge) =>
                    edge.to !== undefined &&
                    (edge.to.startsWith('test-support/') || edge.to.startsWith('architecture/')),
            )
            .map((edge) => `${edge.from} -> ${edge.specifier}`)

    it('shipped code imports nothing from src/test-support or src/architecture', () => {
        expect(testCodeOffenders(edges)).toEqual([])
    })

    it('names a shipped file that reaches src/test-support or src/architecture', () => {
        const controller = 'app/features/notifications/notification-controller.ts'
        const found = extractFromText(controller, [
            "import { uid } from '../../../test-support/ids.js'",
            "import type { ImportEdge } from '#app/../architecture/import-graph.js'",
            "export { srcDir } from '../../../architecture/import-graph.js'",
            "const graph = () => import('../../../architecture/import-graph.js')",
        ])
        expect(testCodeOffenders(found.edges)).toEqual([
            `${controller} -> ../../../test-support/ids.js`,
            `${controller} -> #app/../architecture/import-graph.js`,
            `${controller} -> ../../../architecture/import-graph.js`,
            `${controller} -> ../../../architecture/import-graph.js`,
        ])
    })

    it.runIf(HAS_SAMPLE_MODULES)(
        "names a layer that reaches a layer above it through another feature's index.ts",
        () => {
            // Both spellings of another feature's index meet at one file, so neither escapes the rule.
            const helper = 'app/features/support/support-budget.ts'
            const prompts = 'app/features/prompts/index.ts'
            expect(resolveFrom(helper, '../prompts/index.js')).toBe(prompts)
            expect(resolveFrom(helper, '#app/features/prompts/index.js')).toBe(prompts)
            const take = (
                from: string,
                to: string,
                specifier: string,
                names: readonly string[] | undefined,
                typeOnly = false,
            ): ImportEdge => ({
                from,
                to,
                specifier,
                kind: 'import',
                typeOnly,
                bindings: names?.map((name) => ({ imported: name, local: name })),
            })
            const mfa = 'app/features/mfa/index.ts'
            const helperToService = take(helper, prompts, '../prompts/index.js', ['promptService'])
            const helperToServiceAlias = take(helper, prompts, '#app/features/prompts/index.js', [
                'promptService',
            ])
            // A type counts as the file that declares it, as inside a feature.
            const helperToServiceType = take(
                'app/features/support/support-inflight-lock.ts',
                mfa,
                '#app/features/mfa/index.js',
                ['SecondStepMethod'],
                true,
            )
            // A whole-module import reaches every file of the index.
            const helperToWholeIndex = take(
                'app/features/support/support-inflight-lock.ts',
                mfa,
                '#app/features/mfa/index.js',
                undefined,
            )
            const transformerToService = take(
                'app/features/support/support-transformer.ts',
                prompts,
                '#app/features/prompts/index.js',
                ['promptService'],
            )
            const routesToService = take(
                'app/features/support/routes.ts',
                prompts,
                '#app/features/prompts/index.js',
                ['promptService'],
            )
            // Allowed: a helper takes a helper of another feature, a service and a controller its
            // service.
            const helperToHelper = take(
                'app/features/support/support-inflight-lock.ts',
                mfa,
                '#app/features/mfa/index.js',
                ['PendingOAuthLink'],
                true,
            )
            const serviceToService = take(
                'app/features/support/support-service.ts',
                prompts,
                '#app/features/prompts/index.js',
                ['promptService'],
            )
            const controllerToService = take(
                'app/features/support/support-controller.ts',
                mfa,
                '#app/features/mfa/index.js',
                ['mfaResetService'],
            )
            expect(
                crossFeatureLayerOffenders([
                    ...edges,
                    helperToService,
                    helperToServiceAlias,
                    helperToServiceType,
                    helperToWholeIndex,
                    transformerToService,
                    routesToService,
                    helperToHelper,
                    serviceToService,
                    controllerToService,
                ]),
            ).toEqual([
                `${helper} (helper) -> ../prompts/index.js { promptService } (service)`,
                `${helper} (helper) -> #app/features/prompts/index.js { promptService } (service)`,
                'app/features/support/support-inflight-lock.ts (helper) -> #app/features/mfa/index.js { SecondStepMethod } (service)',
                'app/features/support/support-inflight-lock.ts (helper) -> #app/features/mfa/index.js (service)',
                'app/features/support/support-transformer.ts (transformer) -> #app/features/prompts/index.js { promptService } (service)',
                'app/features/support/routes.ts (routes) -> #app/features/prompts/index.js { promptService } (service)',
            ])
        },
    )

    // A name re-exported by an index from another index is followed to the file that declares it.
    it("follows a name through an index that re-exports another feature's index", () => {
        const relay: ImportEdge = {
            from: 'app/features/support/index.ts',
            to: 'app/features/mfa/index.ts',
            specifier: '#app/features/mfa/index.js',
            kind: 'export',
            typeOnly: true,
            bindings: [
                { imported: 'PendingOAuthLink', local: 'RelayedLink' },
                { imported: 'SecondStepMethod', local: 'RelayedMethod' },
            ],
        }
        const take = (name: string): ImportEdge => ({
            from: 'app/features/prompts/prompt-texts.ts',
            to: 'app/features/support/index.ts',
            specifier: '#app/features/support/index.js',
            kind: 'import',
            typeOnly: true,
            bindings: [{ imported: name, local: name }],
        })
        expect(
            crossFeatureLayerOffenders([
                ...edges,
                relay,
                take('RelayedLink'),
                take('RelayedMethod'),
            ]),
        ).toEqual([
            'app/features/prompts/prompt-texts.ts (helper) -> #app/features/support/index.js { RelayedMethod } (service)',
        ])
    })

    it('the backend runtime import graph has no cycles beyond the known ones', () => {
        const key = (members: readonly string[]): string => [...members].sort().join(' <-> ')
        const found = runtimeCycles().map(key)
        const known = KNOWN_CYCLES.map((cycle) => key(cycle.files))
        expect(found.filter((cycle) => !known.includes(cycle))).toEqual([])
        // A broken cycle leaves the list: a stale exception would hide a new one.
        expect(known.filter((cycle) => !found.includes(cycle))).toEqual([])
    })
})

// The module boundary (feat-398): the base code reaches a module only at the assembly points,
// each through the module's entry of its slot; a module reaches another only through its index.ts,
// and only one it requires. A module removed with its slot lines leaves no import behind.
describe('module boundary', () => {
    const edgeTo = (from: string, specifier: string): ImportEdge => ({
        from,
        to: resolveFrom(from, specifier),
        specifier,
        kind: 'import',
        typeOnly: false,
    })

    it('every file and folder a module names exists', () => {
        expect(
            MODULE_NAMES.flatMap((name) =>
                (MODULE_FILES[name] ?? [])
                    .filter((entry) => !files.some((file) => ownedBy(file, entry)))
                    .map((entry) => `${name}: ${entry}`),
            ),
        ).toEqual([])
        // A file belongs to one module at most.
        expect(
            files.filter(
                (file) =>
                    MODULE_NAMES.filter((name) =>
                        (MODULE_FILES[name] ?? []).some((entry) => ownedBy(file, entry)),
                    ).length > 1,
            ),
        ).toEqual([])
    })

    it('the base code imports a module only at an assembly point, through the entry of its slot', () => {
        // Every assembly point an installed module has a slot in takes something from a module:
        // a stale one would check nothing.
        const used = new Set(
            MANIFESTS.flatMap((manifest) =>
                manifest.slots
                    .filter((entry) => entry.file.startsWith(BACKEND_SRC))
                    .map((entry) => entry.file.slice(BACKEND_SRC.length)),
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
        expect(moduleBoundaryOffenders(edges)).toEqual([])
    })

    it('every known exception is still taken', () => {
        expect(
            KNOWN_MODULE_EXCEPTIONS.filter(
                (exception) =>
                    !edges.some((edge) => edge.from === exception.from && edge.to === exception.to),
            ),
        ).toEqual([])
    })

    it.runIf(HAS_SAMPLE_MODULES)(
        'names an import of a module from the base code, past an entry or across modules',
        () => {
            const samples = [
                // The base code outside the assembly points, a value or a type.
                edgeTo('app/features/admin/admin-service.ts', '#app/features/support/index.js'),
                {
                    ...edgeTo('app/shared/user/user-service.ts', '#app/modules/ai/index.js'),
                    typeOnly: true,
                },
                edgeTo('scripts/seed/run-seed.ts', '../../app/modules/support/seed.js'),
                // An assembly point past the entry of its slot.
                edgeTo('app/http/http-routes.ts', '#app/features/prompts/routes.js'),
                edgeTo('app/http/http-routes.ts', '#app/modules/ai/jobs.js'),
                edgeTo(
                    'app/scheduler/jobs/index.ts',
                    '#app/scheduler/jobs/llm-prompt-retention.js',
                ),
                edgeTo('index.ts', '#app/features/prompts/index.js'),
                // Across modules: past the index.ts, or one the module does not require.
                edgeTo(
                    'app/features/support/support-llm-service.ts',
                    '#app/modules/ai/ai-provider.js',
                ),
                edgeTo('app/features/support/support-service.ts', '#app/modules/ai/routes.js'),
                edgeTo('app/features/prompts/prompt-service.ts', '#app/features/support/index.js'),
                // The tables of a module the importer does not require, or from the base code.
                edgeTo('app/features/prompts/prompt-repository.ts', '#database/modules/support.js'),
                edgeTo('app/features/admin/admin-service.ts', '#database/modules/ai.js'),
            ]
            // Each sample resolves: a typo would test nothing.
            expect(samples.filter((sample) => sample.to === undefined)).toEqual([])
            expect(moduleBoundaryOffenders([...edges, ...samples])).toEqual(
                samples.map((sample) => `${sample.from} -> ${sample.specifier}`),
            )
            // The allowed forms stay allowed.
            expect(
                moduleBoundaryOffenders([
                    edgeTo(
                        'app/features/support/support-llm-service.ts',
                        '#app/modules/ai/index.js',
                    ),
                    edgeTo('app/http/http-routes.ts', '#app/modules/ai/routes.js'),
                    // The tables of a module it requires.
                    edgeTo('app/modules/support/seed.ts', '#database/modules/ai.js'),
                ]),
            ).toEqual([])
        },
    )

    it('every assembly point holds its slots, and takes a module in blocks under its anchors', () => {
        const problems = Object.entries(ASSEMBLY_POINTS).flatMap(([point, { slots }]) => {
            const text = readFileSync(join(srcDir, point), 'utf8')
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
            const loose = unanchoredModuleLines(text, specifiers).map((line) => `${point}: ${line}`)
            return [...missing, ...loose]
        })
        expect(problems).toEqual([])
    })

    it('names a module import outside the blocks under the anchors', () => {
        const specifier = '#app/modules/ai/routes.js'
        expect(
            unanchoredModuleLines(
                [
                    "import { a } from '#app/features/a/routes.js'",
                    '// @module-imports',
                    `import { aiModuleRoutes } from '${specifier}'`,
                    '',
                    `import { late } from '${specifier}'`,
                ].join('\n'),
                [specifier],
            ),
        ).toEqual([`import { late } from '${specifier}'`])
    })
})

// The core boundary (docs/plan/backend-app-vendor-split.md, step 0): vendor/ is the core (server,
// routing, validation, middleware execution, sessions, rate limit, logger) and imports nothing
// from app/, not even a type; the application hands the core what it needs through the core's
// entry calls. Every import form counts: a type, a re-export, an `import()`, and a path that
// reaches app/ through config/, database/ or any other folder outside vendor/ and app/. Specs of
// vendor/ count too, with what they name to the test runner (`vi.mock`, `vi.importActual`).
//
// The violations that remain are listed by exact path; the lists only shrink. A pair whose file
// moves keeps its entry with the new path; a link between two files not linked before is new.

/** A path of the shipped code from a file of vendor/ to a file of app/, and the step that cuts it. */
interface CoreBoundaryException {
    readonly path: readonly string[]
    readonly why: string
    readonly removedBy: string
}
// Empty since step C (feat-431): a new path is a violation, not an entry.
const VENDOR_TO_APP_BASELINE: readonly CoreBoundaryException[] = []

/**
 * A file of app/ a spec of vendor/ imports or mocks. `permanent`: the spec assembles the
 * application (a server or transport spec on the real route tables, a session flow through the
 * services of app/). `temporary`: the spec reaches app/ only because a file has not moved yet;
 * `removedBy` names the step that ends it.
 */
type SpecAppDep =
    | { readonly to: string; readonly kind: 'permanent' }
    | { readonly to: string; readonly kind: 'temporary'; readonly removedBy: string }
interface SpecException {
    readonly why: string
    readonly deps: readonly SpecAppDep[]
}
const permanent = (to: string): SpecAppDep => ({ to, kind: 'permanent' })
/** A session flow through the sign-in and session services of app/ against a real Redis. */
const SESSION_FLOW_DEPS: readonly SpecAppDep[] = [
    permanent('app/features/notifications/user-notification-service.ts'),
    // The repositories the flow replaces.
    permanent('app/shared/user/user-repository.ts'),
    permanent('app/shared/auth/password-reset-repository.ts'),
    permanent('app/shared/auth/session-token-check.ts'),
]
const VENDOR_SPECS_APP_DEPS: Readonly<Record<string, SpecException>> = {
    'vendor/start/upload-limits.transport.spec.ts': {
        why: 'uploads at the body limits of the application routes',
        deps: [permanent('app/shared/http/upload-limits.ts')],
    },
    'vendor/utils/session/logout-all.redis.test.ts': {
        why: 'logout-all through the sign-in controller, the session services and the middleware kernel of app/',
        deps: [
            ...SESSION_FLOW_DEPS,
            permanent('app/features/auth/sign-in-controller.ts'),
            permanent('app/shared/audit/audit-events-repository.ts'),
            // Its routes run csrf_guard: the executor takes the kernel the spec sets, as
            // initServer does.
            permanent('app/http/kernel.ts'),
        ],
    },
    'vendor/utils/session/session-store.redis.test.ts': {
        why: 'the session store through the auth service and the session services of app/',
        deps: [...SESSION_FLOW_DEPS, permanent('app/features/auth/auth-service.ts')],
    },
}

const isCore = (path: string): boolean => path.startsWith('vendor/')
const isApp = (path: string): boolean => path.startsWith('app/')
const pathKey = (path: readonly string[]): string => path.join(' -> ')

/**
 * Every path of the shipped code from a file of vendor/ to a file of app/: a direct edge, or the
 * shortest chain through files outside vendor/ and app/ (config/, database/, …) for each file of
 * app/ it reaches. A chain does not pass through vendor/ (its direct edge is enough) nor go on
 * inside app/.
 */
const coreToAppPaths = (among: readonly ImportEdge[]): string[] => {
    const targets = new Map<string, string[]>()
    for (const edge of among) {
        if (edge.to === undefined) continue
        const list = targets.get(edge.from) ?? []
        if (!list.includes(edge.to)) list.push(edge.to)
        targets.set(edge.from, list)
    }
    const found: string[] = []
    for (const start of [...targets.keys()].filter(isCore).sort()) {
        const previous = new Map<string, string>()
        const queue: string[] = []
        const reached = new Set<string>()
        const step = (from: string): void => {
            for (const to of [...(targets.get(from) ?? [])].sort()) {
                if (isApp(to)) {
                    if (reached.has(to)) continue
                    reached.add(to)
                    const chain = [to]
                    for (let at = from; at !== start; at = previous.get(at) ?? start) chain.push(at)
                    found.push(pathKey([start, ...chain.reverse()]))
                } else if (!isCore(to) && !previous.has(to)) {
                    previous.set(to, from)
                    queue.push(to)
                }
            }
        }
        step(start)
        for (let next = queue.shift(); next !== undefined; next = queue.shift()) step(next)
    }
    return found.sort()
}

/** The files of app/ each spec of vendor/ imports or mocks, by spec. */
const specAppDeps = (among: readonly ImportEdge[]): Map<string, string[]> => {
    const deps = new Map<string, string[]>()
    for (const edge of among) {
        if (!isCore(edge.from) || edge.to === undefined || !isApp(edge.to)) continue
        const list = deps.get(edge.from) ?? []
        if (!list.includes(edge.to)) list.push(edge.to)
        deps.set(edge.from, list)
    }
    return deps
}

/** The links of the specs of vendor/ into app/ that no exception lists. */
const unlistedSpecDeps = (among: readonly ImportEdge[]): string[] =>
    [...specAppDeps(among)].flatMap(([spec, deps]) =>
        deps
            .filter((to) => !(VENDOR_SPECS_APP_DEPS[spec]?.deps ?? []).some((dep) => dep.to === to))
            .map((to) => `${spec} -> ${to}`),
    )

describe('specs', () => {
    // vitest mocks a path that resolves to no file without a word, so a spec whose mocked module
    // moved would go on mocking nothing. Checked in the template, which holds every module: in a
    // generated project (.template.json) a spec may mock a file of a module the profile left out,
    // which is harmless there.
    it.runIf(!existsSync(join(packageRoot, '../../.template.json')))(
        'every backend specifier of a spec resolves, the ones it names to vi.mock included',
        () => {
            const all = collectTestImports(() => true)
            expect(all.files.length).toBeGreaterThan(300)
            expect(
                all.edges
                    .filter((edge) => /^(\.|#)/.test(edge.specifier) && edge.to === undefined)
                    .map((edge) => `${edge.from} -> ${edge.specifier}`),
            ).toEqual([])
        },
    )

    it('names a vi.mock of a path that is not there', () => {
        const spec = 'vendor/utils/network/ws-close-lifecycle.spec.ts'
        const { edges: found } = extractTestFromText(spec, [
            "vi.mock('../routing/ws-api-dispatcher.js', () => ({}))",
        ])
        expect(found.filter((edge) => edge.to === undefined).map((edge) => edge.specifier)).toEqual(
            ['../routing/ws-api-dispatcher.js'],
        )
    })
})

describe('core boundary', () => {
    const specs = collectTestImports(isCore)
    const baseline = VENDOR_TO_APP_BASELINE.map((exception) => pathKey(exception.path))

    it('the shipped code of vendor/ reaches app/ only by the listed paths, and every listed path is still there', () => {
        const found = coreToAppPaths(edges)
        expect(found.filter((path) => !baseline.includes(path))).toEqual([])
        // A cut path leaves the list: a stale entry would hide a new one.
        expect(baseline.filter((path) => !found.includes(path))).toEqual([])
    })

    // The queue engine knows no SQL and no database: the PG store and enqueue live in app/queue.
    it('vendor/queue imports nothing of database/ or app/, not even as types', () => {
        expect(files.filter((path) => path.startsWith('vendor/queue/'))).not.toEqual([])
        expect(
            edges
                .filter(
                    (edge) =>
                        edge.from.startsWith('vendor/queue/') &&
                        edge.to !== undefined &&
                        (edge.to.startsWith('database/') || isApp(edge.to)),
                )
                .map((edge) => `${edge.from} -> ${edge.specifier}`),
        ).toEqual([])
    })

    it('the specs of vendor/ reach app/ only by their listed links, and every listed link is still there', () => {
        expect(specs.files.length).toBeGreaterThan(50)
        // A specifier the collector cannot read would escape the rule.
        expect(specs.nonLiteralImports).toEqual([])
        expect(
            specs.edges
                .filter((edge) => /^(\.|#)/.test(edge.specifier) && edge.to === undefined)
                .map((edge) => `${edge.from} -> ${edge.specifier}`),
        ).toEqual([])
        expect(unlistedSpecDeps(specs.edges)).toEqual([])
        const found = specAppDeps(specs.edges)
        expect(
            Object.entries(VENDOR_SPECS_APP_DEPS).flatMap(([spec, { deps }]) =>
                deps
                    .filter((dep) => !(found.get(spec) ?? []).includes(dep.to))
                    .map((dep) => `${spec} -> ${dep.to}`),
            ),
        ).toEqual([])
    })

    it('names a direct import, a type import, a re-export and a path through config/ from vendor/ into app/', () => {
        const logger = 'vendor/utils/logger.ts'
        const env = 'vendor/utils/env/env-reader.ts'
        const types = 'vendor/types/types.d.ts'
        const samples = [
            ...extractFromText(logger, [
                "import { readinessService } from '#app/features/health/readiness-service.js'",
            ]).edges,
            ...extractFromText(logger, [
                "import type { UserId } from '../../app/shared/domain/ids.js'",
            ]).edges,
            ...extractFromText(logger, ["export { kernel } from '#app/http/kernel.js'"]).edges,
            // config/auth.ts imports a file of app/.
            ...extractFromText(env, ["import authConfig from '#config/auth.js'"]).edges,
            // A type of the application in the core's declaration file.
            ...extractFromText(types, ["import type { UserId } from '#app/shared/domain/ids.js'"])
                .edges,
        ]
        expect(samples.filter((sample) => sample.to === undefined)).toEqual([])
        const found = coreToAppPaths([...edges, ...samples])
        expect(found.filter((path) => !baseline.includes(path))).toEqual([
            `${types} -> app/shared/domain/ids.ts`,
            `${env} -> config/auth.ts -> app/shared/auth/sms-providers.ts`,
            `${logger} -> app/features/health/readiness-service.ts`,
            `${logger} -> app/http/kernel.ts`,
            `${logger} -> app/shared/domain/ids.ts`,
        ])
    })

    it('names a vi.mock of app/ in an unlisted spec and a new link of a listed spec', () => {
        const fresh = 'vendor/utils/helpers/fresh.spec.ts'
        const listed = 'vendor/start/upload-limits.transport.spec.ts'
        const samples = [
            ...extractTestFromText(fresh, [
                "vi.mock('#app/http/http-routes.js', () => ({ default: [] }))",
            ]).edges,
            ...extractTestFromText(listed, [
                "const actual = await vi.importActual('#app/features/auth/index.js')",
            ]).edges,
        ]
        expect(unlistedSpecDeps([...specs.edges, ...samples])).toEqual([
            `${listed} -> app/features/auth/index.ts`,
            `${fresh} -> app/http/http-routes.ts`,
        ])
    })
})
