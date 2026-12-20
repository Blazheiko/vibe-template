// docs/quality/code-quality-gaps.md, "P1. Захист TypeScript і ESLint": every tsconfig of the
// repository is listed below, and its effective compilerOptions (after `extends`, read through
// the TypeScript API) carry the required flags. A flag is off only as a recorded exception with
// its reason; an exception whose flag is on again fails too, so the list only shrinks.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, globSync, readFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** Flags every compiling tsconfig has on (`true`). */
const REQUIRED_FLAGS = [
    'strict',
    'noUncheckedIndexedAccess',
    'noImplicitReturns',
    'noFallthroughCasesInSwitch',
    'noUnusedLocals',
    'noUnusedParameters',
    'exactOptionalPropertyTypes',
    'noImplicitOverride',
    'noPropertyAccessFromIndexSignature',
    'noUncheckedSideEffectImports',
    // Declaration files of dependencies are not ours to fix; their checks stay off.
    'skipLibCheck',
]

// `strict` turns these on unless a config sets one to false, which would weaken it silently.
const STRICT_FAMILY = [
    'noImplicitAny',
    'noImplicitThis',
    'strictNullChecks',
    'strictFunctionTypes',
    'strictBindCallApply',
    'strictPropertyInitialization',
    'strictBuiltinIteratorReturn',
    'useUnknownInCatchVariables',
    'alwaysStrict',
]

/**
 * Every tsconfig of the repository. `compiles`: its effective options are checked;
 * `solution`: `files: []` with references only, compiles nothing, so it carries no flags.
 * A tsconfig missing here fails: add it with its kind.
 */
const TSCONFIGS = {
    'tsconfig.base.json': 'compiles',
    'tsconfig.json': 'solution',
    'documentation/tsconfig.json': 'compiles',
    'scripts/eslint-rules/fixtures/tsconfig.json': 'compiles',
    'packages/shared/tsconfig.json': 'compiles',
    'packages/backend/tsconfig.json': 'compiles',
    'packages/backend/tsconfig.build.json': 'compiles',
    'packages/backend/tsconfig.tools.json': 'compiles',
    'packages/frontend/tsconfig.json': 'solution',
    'packages/frontend/tsconfig.app.json': 'compiles',
    'packages/frontend/tsconfig.node.json': 'compiles',
    'packages/frontend/tsconfig.sw.json': 'compiles',
    'packages/frontend/tsconfig.vitest.json': 'compiles',
    'packages/frontend/e2e/tsconfig.json': 'compiles',
    'packages/frontend/e2e-csp/tsconfig.json': 'compiles',
    'packages/frontend/e2e-live/tsconfig.json': 'compiles',
    'packages/frontend/e2e-security/tsconfig.json': 'compiles',
    'packages/frontend/e2e-stale-build/tsconfig.json': 'compiles',
    'packages/landing/tsconfig.json': 'solution',
    'packages/landing/tsconfig.app.json': 'compiles',
    'packages/landing/tsconfig.node.json': 'compiles',
    'packages/landing/tsconfig.vitest.json': 'compiles',
    'packages/landing/e2e/tsconfig.json': 'compiles',
}

/**
 * The tsconfigs of an optional module (modules/<name>/module.json lists them): a project made
 * without the module (new-project, base profile) has neither them nor modules/<name>, so they
 * are left out there; in the template every module is there and they are checked.
 */
const MODULE_TSCONFIGS = {
    'packages/frontend/tsconfig.sw.json': 'pwa',
    'packages/frontend/e2e-stale-build/tsconfig.json': 'pwa',
}
const installed = (tsconfig) =>
    MODULE_TSCONFIGS[tsconfig] === undefined ||
    existsSync(join(ROOT, 'modules', MODULE_TSCONFIGS[tsconfig]))
/** The entries of TSCONFIGS this tree has: those of a module not in it are left out. */
const treeTsconfigs = () => Object.entries(TSCONFIGS).filter(([tsconfig]) => installed(tsconfig))

/**
 * Required flags that stay off, each with the reason (the error it would cause and where).
 * Shape: `{ tsconfig, flag, reason }`. Remove an entry once its flag is on: a stale one fails.
 */
// Measured 2026-12-20 with the flag on (vue-tsc --build): 157 errors TS4111 in 30 files (app 126
// in 23, vitest 31 in 7). Vue's untyped `$slots.name` in templates (Slots is an index signature),
// `import.meta.env` reads and the Record<string, unknown> payload guards (ws-payload-guards.ts,
// response-normalizer.ts). Follow-up: typed slots (defineSlots) and bracket access, then remove
// both entries.
const FRONTEND_INDEX_SIGNATURE_REASON =
    'frontend src: 157 errors TS4111 in 30 files (Vue $slots in templates, import.meta.env, payload guards); a follow-up feature turns it on'

const EXCEPTIONS = [
    {
        tsconfig: 'packages/frontend/tsconfig.app.json',
        flag: 'noPropertyAccessFromIndexSignature',
        reason: FRONTEND_INDEX_SIGNATURE_REASON,
    },
    {
        tsconfig: 'packages/frontend/tsconfig.vitest.json',
        flag: 'noPropertyAccessFromIndexSignature',
        reason: FRONTEND_INDEX_SIGNATURE_REASON,
    },
]

const SKIPPED_DIRS = new Set([
    'node_modules',
    'dist',
    'dist-ssr',
    'coverage',
    'cache',
    '.git',
    '.claude',
    'playwright-report',
    'test-results',
])

function findTsconfigs() {
    return globSync('**/tsconfig*.json', {
        cwd: ROOT,
        exclude: (entry) => SKIPPED_DIRS.has(typeof entry === 'string' ? entry : entry.name),
    })
        .map((file) => file.split(sep).join('/'))
        .sort()
}

// Options only: directory reads return nothing, so parsing does not walk the include globs.
const parseHost = {
    useCaseSensitiveFileNames: ts.sys.useCaseSensitiveFileNames,
    fileExists: ts.sys.fileExists,
    readFile: ts.sys.readFile,
    readDirectory: () => [],
    getCurrentDirectory: () => ROOT,
    onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
        throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))
    },
}

const NO_INPUTS_FOUND = 18003

function effectiveOptions(tsconfig) {
    const parsed = ts.getParsedCommandLineOfConfigFile(join(ROOT, tsconfig), {}, parseHost)
    assert.ok(parsed, `${tsconfig}: TypeScript could not read it`)
    const errors = parsed.errors.filter((diagnostic) => diagnostic.code !== NO_INPUTS_FOUND)
    assert.deepEqual(
        errors.map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ')),
        [],
        `${tsconfig}: TypeScript reports errors in the config`,
    )
    return parsed.options
}

function rawConfig(tsconfig) {
    const { config, error } = ts.readConfigFile(join(ROOT, tsconfig), ts.sys.readFile)
    assert.equal(error, undefined, `${tsconfig}: cannot be read`)
    return config
}

/** The problems of one compiling tsconfig: a required flag off that is not an exception. */
function checkFlags(tsconfig, options, exceptions) {
    const problems = []
    const excepted = new Set(exceptions.filter((e) => e.tsconfig === tsconfig).map((e) => e.flag))
    for (const flag of REQUIRED_FLAGS) {
        const on = options[flag] === true
        if (!on && !excepted.has(flag)) {
            problems.push(
                `${tsconfig}: compilerOptions.${flag} is ${String(options[flag])}, expected true (required flag; fix the code, or record an exception with its reason in scripts/tsconfig-flags.test.mjs)`,
            )
        }
        if (on && excepted.has(flag)) {
            problems.push(
                `${tsconfig}: compilerOptions.${flag} is true, but EXCEPTIONS still lists it: remove the stale exception from scripts/tsconfig-flags.test.mjs`,
            )
        }
    }
    if (options.strict === true) {
        for (const flag of STRICT_FAMILY) {
            if (options[flag] === false) {
                problems.push(
                    `${tsconfig}: compilerOptions.${flag} is false, expected true or unset (it weakens strict)`,
                )
            }
        }
    }
    return problems
}

test('every tsconfig of the repository is listed', () => {
    const found = findTsconfigs()
    const listed = treeTsconfigs()
        .map(([tsconfig]) => tsconfig)
        .sort()
    const unknown = found.filter((file) => !listed.includes(file))
    const missing = listed.filter((file) => !found.includes(file))
    assert.deepEqual(
        unknown,
        [],
        `tsconfig not listed in TSCONFIGS of scripts/tsconfig-flags.test.mjs: ${unknown.join(', ')}`,
    )
    assert.deepEqual(missing, [], `TSCONFIGS lists files that do not exist: ${missing.join(', ')}`)
})

test('every module tsconfig is listed and belongs to its module', () => {
    for (const [tsconfig, name] of Object.entries(MODULE_TSCONFIGS)) {
        assert.ok(TSCONFIGS[tsconfig] !== undefined, `${tsconfig}: not in TSCONFIGS`)
        const manifest = join(ROOT, 'modules', name, 'module.json')
        if (!existsSync(manifest)) continue
        const { files } = JSON.parse(readFileSync(manifest, 'utf8'))
        assert.ok(
            files.some((path) =>
                path.endsWith('/') ? tsconfig.startsWith(path) : tsconfig === path,
            ),
            `${tsconfig}: modules/${name}/module.json does not list it`,
        )
    }
})

test('every exception names a listed compiling tsconfig, a required flag and a reason', () => {
    for (const exception of EXCEPTIONS) {
        const where = `${exception.tsconfig} ${exception.flag}`
        assert.equal(
            TSCONFIGS[exception.tsconfig],
            'compiles',
            `${where}: not a compiling tsconfig`,
        )
        assert.ok(REQUIRED_FLAGS.includes(exception.flag), `${where}: not a required flag`)
        assert.ok(exception.reason.trim().length > 20, `${where}: the reason is missing`)
    }
})

test('solution tsconfigs compile nothing', () => {
    for (const [tsconfig, kind] of treeTsconfigs()) {
        if (kind !== 'solution') continue
        const config = rawConfig(tsconfig)
        assert.deepEqual(config.files, [], `${tsconfig}: a solution config has "files": []`)
        assert.equal(config.include, undefined, `${tsconfig}: a solution config has no "include"`)
        assert.ok(
            Array.isArray(config.references) && config.references.length > 0,
            `${tsconfig}: a solution config lists its references`,
        )
    }
})

test('compiling tsconfigs carry the required flags', () => {
    const problems = []
    for (const [tsconfig, kind] of treeTsconfigs()) {
        if (kind !== 'compiles') continue
        problems.push(...checkFlags(tsconfig, effectiveOptions(tsconfig), EXCEPTIONS))
    }
    assert.deepEqual(problems, [], `\n${problems.join('\n')}`)
})

test('checkFlags names a weakened flag, a weakened strict member and a stale exception', () => {
    const allOn = Object.fromEntries(REQUIRED_FLAGS.map((flag) => [flag, true]))
    assert.deepEqual(checkFlags('a/tsconfig.json', allOn, []), [])

    const [weakened] = checkFlags('a/tsconfig.json', { ...allOn, noImplicitOverride: false }, [])
    assert.match(
        weakened ?? '',
        /a\/tsconfig\.json: compilerOptions\.noImplicitOverride is false, expected true/,
    )

    const [unset] = checkFlags('a/tsconfig.json', { ...allOn, skipLibCheck: undefined }, [])
    assert.match(unset ?? '', /compilerOptions\.skipLibCheck is undefined, expected true/)

    const [strictMember] = checkFlags('a/tsconfig.json', { ...allOn, strictNullChecks: false }, [])
    assert.match(strictMember ?? '', /compilerOptions\.strictNullChecks is false.*weakens strict/)

    const exception = { tsconfig: 'a/tsconfig.json', flag: 'noImplicitOverride', reason: 'x' }
    assert.deepEqual(
        checkFlags('a/tsconfig.json', { ...allOn, noImplicitOverride: false }, [exception]),
        [],
    )
    const [stale] = checkFlags('a/tsconfig.json', allOn, [exception])
    assert.match(stale ?? '', /noImplicitOverride is true, but EXCEPTIONS still lists it/)
})
