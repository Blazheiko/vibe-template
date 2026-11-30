// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// feat-296 (Р13): a signed-in user starts at SIGNED_IN_HOME (the dashboard). Only the actions
// about the account lead to the account page; this list names the files allowed to point there.
// A new navigation to the account outside it fails here: use SIGNED_IN_HOME or
// resolveSignedInTarget (utils/navigation-target.ts), or add the file with the reason.
const ALLOWED: Record<string, string> = {
    'router/index.ts': 'the route itself',
    'views/UserAccount.vue': 'the page itself',
    'utils/navigation-target.ts': 'a recovery session opens its account page',
    'utils/staff-mfa.ts': 'the staff MFA refusal opens the security section',
    'views/VerifyEmailView.vue': '"Open the account" after the email is confirmed',
    'components/MenuButton.vue': '"My account" in the menu',
    'views/DashboardView.vue': 'the account card and the email reminder',
    'components/dashboard/DashboardSecurityCard.vue':
        'feat-303: the security card opens the sessions and sign-in security sections',
    'components/account/SignInSecurity.vue': 'back to the account after a new sign-in',
    'components/account/PasskeyList.vue': 'back to the account after a new sign-in',
}

const SRC = fileURLToPath(new URL('../', import.meta.url))

const sourceFiles = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) return name === '__tests__' ? [] : sourceFiles(path)
        return /\.(ts|vue)$/.test(name) ? [path] : []
    })

/** The code of a file without its comments (a comment may name the page). */
const codeOf = (path: string): string =>
    readFileSync(path, 'utf8')
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|[^:])\/\/.*$/gm, '$1')

/** The route's name, or the path as a string literal (`'/account'`, `"/account?…"`, …). */
const ACCOUNT_REFERENCE = /\bUserAccount\b|['"`]\/account(?=[?#/'"`])/

describe('links to the account page (Р13)', () => {
    const files = sourceFiles(SRC).map((path) => ({
        name: relative(SRC, path).split(sep).join('/'),
        code: codeOf(path),
    }))

    it('only the files of the whitelist point at the account page', () => {
        const offenders = files
            .filter(({ name, code }) => !(name in ALLOWED) && ACCOUNT_REFERENCE.test(code))
            .map(({ name }) => name)
        expect(offenders).toEqual([])
    })

    it('every whitelisted file still points there (the list does not go stale)', () => {
        const stale = Object.keys(ALLOWED).filter(
            (name) =>
                !files.some((file) => file.name === name && ACCOUNT_REFERENCE.test(file.code)),
        )
        expect(stale).toEqual([])
    })

    it('catches a new navigation to the account', () => {
        for (const code of [
            "router.push({ name: 'UserAccount' })",
            "router.push('/account')",
            '<RouterLink to="/account">',
            'router.push(`/account?section=x`)',
        ]) {
            expect(ACCOUNT_REFERENCE.test(code)).toBe(true)
        }
        expect(ACCOUNT_REFERENCE.test("api.get('/account/profile')")).toBe(true)
        expect(ACCOUNT_REFERENCE.test("router.push('/accounts')")).toBe(false)
    })
})
