// The i18n check (feat-463): the locales agree with each other and with the code that reads them.
//
//   error    a key missing in a locale, or one `en` does not have
//   error    a message whose `{parameters}` differ between locales
//   error    a static key in `t('…')` / `$t('…')` / `te('…')` / `keypath="…"` that `en` lacks
//   error    a dynamic key (`t(\`a.${x}\`)`) whose prefix matches no key, or a `t(variable)` call
//            that is not in DYNAMIC_EXCEPTIONS with a reason
//   warning  a key nothing reads (a string literal naming it, or a dynamic prefix over it)
//
// `en` is the reference. The same run works in a `base` project: a module's keys stay in the
// locales when its screens are removed, so they show as unused there, which is why unused keys
// warn; `--strict-unused` turns them into errors (run it against both profiles first).
//
// Usage: node scripts/check-i18n.mjs [--strict-unused] [--verbose]   (from packages/frontend)
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath, pathToFileURL } from 'node:url'

/**
 * Files that call `t(variable)`: the key is computed from data this script cannot enumerate.
 * Each has the reason; a file not listed here that does the same fails the check.
 * @type {ReadonlyArray<{ file: string; reason: string }>}
 */
export const DYNAMIC_EXCEPTIONS = [
    {
        file: 'src/components/account/AccountSignInMethods.vue',
        reason: 'the key comes from a table of key literals in the file; the literals count as use',
    },
    {
        file: 'src/components/account/PasskeyList.vue',
        reason: 'the key comes from the REASONS table of key literals in the file',
    },
    {
        file: 'src/components/account/ReauthDialog.vue',
        reason: 'the key is a table value or a literal fallback in the file',
    },
    {
        file: 'src/components/account/SignInSecurity.vue',
        reason: 'the key comes from the REASONS and STAFF_NOTICE_TEXT tables of key literals',
    },
    {
        file: 'src/components/menu/MenuLinkItem.vue',
        reason: 'the key is the labelKey of a menu item, a literal in menu-items.ts typed as a key of en',
    },
    {
        file: 'src/components/notifications/NotificationItem.vue',
        reason: 'the key is `notifications.kinds.<kind>.title|body`, covered by notification-kinds.spec.ts',
    },
    {
        file: 'src/components/admin/MfaResetDialog.vue',
        reason: 'the key comes from the REASONS table of key literals in the file',
    },
    {
        file: 'src/components/admin/RoleChangeDialog.vue',
        reason: 'the keys come from role-options.ts: `roleLabelKey`, `roleChangeErrorKey`, `disabledReasonKey`',
    },
    {
        file: 'src/views/admin/AdminLayout.vue',
        reason: 'the key is the `labelKey` of an entry of ADMIN_PAGES (admin-pages.ts)',
    },
    {
        file: 'src/views/admin/AdminUsersView.vue',
        reason: 'the key is `roleLabelKey(role)` (role-options.ts)',
    },
    {
        file: 'src/utils/error-text.ts',
        reason: 'the key is `errors.code.*` / `errors.reason.*`, covered by error-text.spec.ts',
    },
    {
        file: 'src/views/DashboardView.vue',
        reason: 'the key is the title or text of a card, a literal in the card table of the file',
    },
    {
        file: 'src/views/Login.vue',
        reason: 'the key comes from OAUTH_ERROR_REASONS, a table of key literals',
    },
    {
        file: 'src/views/ResetPasswordView.vue',
        reason: 'the key comes from PASSWORD_PROBLEM_MESSAGE_KEY, a table of key literals',
    },
    {
        file: 'src/views/UserAccount.vue',
        reason: 'the key is the title of an account section, a literal in the section table',
    },
    {
        file: 'src/views/admin/AdminAuditLogView.vue',
        reason: 'a choice between two key literals',
    },
]

/**
 * Key prefixes read by code this script cannot follow, each with the reason.
 * @type {ReadonlyArray<{ prefix: string; reason: string }>}
 */
export const UNUSED_EXCEPTIONS = [
    {
        prefix: 'errors.code.',
        reason: 'read by error-text.ts through the error code (error-text.spec.ts lists every code)',
    },
    {
        prefix: 'errors.reason.',
        reason: 'read by error-text.ts through the error reason (error-text.spec.ts lists every reason)',
    },
    {
        prefix: 'admin.roles.',
        reason: 'read through `roleLabelKey(role)` (role-options.ts)',
    },
    {
        prefix: 'notifications.kinds.',
        reason: 'NotificationItem.vue builds the key from the kind (notification-kinds.spec.ts)',
    },
]

const CALL = /(?:(?<![\w$.])\$?|(?<=\bi18n\.global\.)|(?<=\bi18n\.))(?:t|te|tm)\(\s*/g
const KEYPATH = /\bkeypath=(["'])([^"']+)\1/g
// A string that looks like a key, found on its own: a lexer that pairs quotes would be thrown off by
// an apostrophe in a comment or a text.
const KEY_LITERAL = /(['"`])([A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)+)\1/g

/** The leaves of a message tree as `key → text` (arrays by index). */
export function flatten(tree, prefix = '') {
    /** @type {Map<string, string>} */
    const out = new Map()
    for (const [name, value] of Object.entries(tree)) {
        const key = prefix === '' ? name : `${prefix}.${name}`
        if (typeof value === 'string') out.set(key, value)
        else if (value !== null && typeof value === 'object') {
            for (const [k, v] of flatten(value, key)) out.set(k, v)
        }
    }
    return out
}

/** The `{name}` parameters of a message (a plural message: all its forms together). */
export function parametersOf(message) {
    return [...new Set([...message.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort()
}

const lineOf = (text, index) => text.slice(0, index).split('\n').length

/**
 * What one source file says about keys.
 * @returns {{ calls: {key:string,line:number}[], dynamic: {prefix:string,line:number}[],
 *   unknown: {line:number,snippet:string}[], literals: Set<string> }}
 */
export function scanSource(text) {
    const calls = []
    const dynamic = []
    const unknown = []
    const literals = new Set()

    for (const m of text.matchAll(KEY_LITERAL)) literals.add(m[2])

    for (const m of text.matchAll(CALL)) {
        const start = m.index + m[0].length
        const rest = text.slice(start)
        const line = lineOf(text, m.index)
        const quote = rest[0]
        if (quote === "'" || quote === '"' || quote === '`') {
            const end = rest.indexOf(quote, 1)
            if (end === -1) continue
            const body = rest.slice(1, end)
            const after = rest.slice(end + 1).trimStart()[0]
            const interpolated = body.indexOf('${')
            if (quote === '`' && interpolated !== -1) {
                dynamic.push({ prefix: body.slice(0, interpolated), line })
            } else if (after === ',' || after === ')') {
                calls.push({ key: body, line })
            } else {
                // 'a.' + part
                dynamic.push({ prefix: body, line })
            }
            continue
        }
        // t(variable), t(key.value), t(cond ? 'a.b' : 'a.c')
        const argument = rest.slice(
            0,
            rest.search(/[\n)]/) === -1 ? undefined : rest.search(/[\n)]/),
        )
        unknown.push({ line, snippet: argument ?? rest.slice(0, 40) })
    }

    for (const m of text.matchAll(KEYPATH)) {
        calls.push({ key: m[2], line: lineOf(text, m.index) })
    }
    return { calls, dynamic, unknown, literals }
}

/**
 * @param {{ locales: Record<string, object>, sources: { file: string; text: string }[],
 *   dynamicExceptions?: typeof DYNAMIC_EXCEPTIONS, unusedExceptions?: typeof UNUSED_EXCEPTIONS }} input
 * @returns {{ errors: string[], warnings: string[] }}
 */
export function analyse({
    locales,
    sources,
    dynamicExceptions = DYNAMIC_EXCEPTIONS,
    unusedExceptions = UNUSED_EXCEPTIONS,
}) {
    const errors = []
    const warnings = []
    const flat = Object.fromEntries(Object.entries(locales).map(([c, t]) => [c, flatten(t)]))
    const reference = flat.en
    if (reference === undefined)
        return { errors: ['locales: en is the reference and is missing'], warnings }

    for (const [code, messages] of Object.entries(flat)) {
        if (code === 'en') continue
        for (const [key, text] of reference) {
            const own = messages.get(key)
            if (own === undefined) {
                errors.push(`${code}: missing key ${key}`)
                continue
            }
            const want = parametersOf(text).join(',')
            const have = parametersOf(own).join(',')
            if (want !== have) {
                errors.push(`${code}: ${key} has parameters {${have}}, en has {${want}}`)
            }
        }
        for (const key of messages.keys()) {
            if (!reference.has(key)) errors.push(`${code}: key ${key} is not in en`)
        }
    }

    const used = new Set()
    const prefixes = new Set()
    const dynamicAllowed = new Set(dynamicExceptions.map((e) => e.file))
    const keys = [...reference.keys()]

    for (const { file, text } of sources) {
        const scan = scanSource(text)
        for (const { key, line } of scan.calls) {
            if (reference.has(key)) used.add(key)
            else errors.push(`${file}:${line}: key ${key} is not in en`)
        }
        for (const { prefix, line } of scan.dynamic) {
            if (prefix !== '' && keys.some((k) => k.startsWith(prefix))) prefixes.add(prefix)
            else if (prefix === '' && dynamicAllowed.has(file)) continue
            else errors.push(`${file}:${line}: dynamic key "${prefix}…" matches no key in en`)
        }
        for (const { line, snippet } of scan.unknown) {
            if (!dynamicAllowed.has(file)) {
                errors.push(
                    `${file}:${line}: t(${snippet}) computes its key; list the file in DYNAMIC_EXCEPTIONS with the reason`,
                )
            }
        }
        for (const literal of scan.literals) {
            if (reference.has(literal)) used.add(literal)
            else if (keys.some((k) => k.startsWith(`${literal}.`))) prefixes.add(`${literal}.`)
        }
    }

    for (const key of keys) {
        if (used.has(key)) continue
        if ([...prefixes].some((p) => key.startsWith(p))) continue
        if (unusedExceptions.some((e) => key.startsWith(e.prefix))) continue
        warnings.push(`unused key ${key}`)
    }
    return { errors, warnings }
}

function walk(dir, out = []) {
    for (const name of readdirSync(dir)) {
        const full = path.join(dir, name)
        if (statSync(full).isDirectory()) {
            if (name === '__tests__' || name === 'locales') continue
            walk(full, out)
        } else if (/\.(vue|ts)$/.test(name) && !/\.(spec|test)\.ts$/.test(name)) out.push(full)
    }
    return out
}

async function main() {
    const root = fileURLToPath(new URL('..', import.meta.url))
    const src = path.join(root, 'src')
    const locales = {}
    for (const name of readdirSync(path.join(src, 'locales'))) {
        const match = /^([a-z]{2})\.ts$/.exec(name)
        if (match === null) continue
        locales[match[1]] = (
            await import(pathToFileURL(path.join(src, 'locales', name)).href)
        ).default
    }
    const sources = walk(src).map((file) => ({
        file: path.relative(root, file),
        text: readFileSync(file, 'utf8'),
    }))
    const { errors, warnings } = analyse({ locales, sources })
    const strict = process.argv.includes('--strict-unused')
    const verbose = process.argv.includes('--verbose')
    const failing = strict ? [...errors, ...warnings] : errors
    for (const e of failing) console.error(`check-i18n: ${e}`)
    if (verbose) for (const w of warnings) console.warn(`check-i18n: warning: ${w}`)
    if (failing.length > 0) {
        console.error(`check-i18n: ${failing.length} problem(s)`)
        process.exit(1)
    }
    console.log(
        `check-i18n: ${Object.keys(locales).join(', ')} agree on ${flatten(locales.en).size} keys; ${warnings.length} unused key(s)${warnings.length > 0 && !verbose ? ' (--verbose lists them)' : ''}.`,
    )
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
    await main()
}
