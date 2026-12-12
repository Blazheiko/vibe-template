import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ms, nowUnixMs, seconds } from 'shared/brand'
import { isActiveRecovery, isFresh, sessionAuthOf } from 'shared/mfa'
import { describe, expect, it } from 'vitest'

// Every place where staff meets MFA asks
// one policy, `staffMfaPolicy` of shared, through services/auth/mfa/staff-policy.ts, so the
// passkey mode of feat-248 changes behaviour in one place.

const SRC = fileURLToPath(new URL('../../../../', import.meta.url))
const POLICY = 'app/services/auth/mfa/staff-policy.ts'

const CONSUMERS = [
    'app/middlewares/permission-guard.ts',
    'app/middlewares/ws-permission-guard.ts',
    'app/websocket/ws-role-sync.ts',
    'app/services/admin/admin-ws-channel-service.ts',
    'app/services/user/role-assignment-service.ts',
    'app/features/mfa/mfa-reset-service.ts',
    // meetsStaffMfa and the factor removals.
    'app/services/auth/sign-in-capability.ts',
    'app/features/mfa/totp-service.ts',
    'app/features/mfa/passkey-service.ts',
]

function sources(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) return sources(path)
        return name.endsWith('.ts') && !/\.(spec|test)\.ts$/.test(name) ? [path] : []
    })
}

const IMPORTS_POLICY = /from '(#app\/services\/auth\/mfa\/|\.\/)staff-policy\.js'/

describe('the staff MFA policy has one source', () => {
    it.each(CONSUMERS)('%s imports the staff policy', (path) => {
        expect(readFileSync(join(SRC, path), 'utf8')).toMatch(IMPORTS_POLICY)
    })

    it('only staff-policy.ts builds the shared policy', () => {
        const builders = sources(SRC)
            .filter((path) =>
                /\bstaffMfaPolicy\(|\bstaffSessionOk\(/.test(readFileSync(path, 'utf8')),
            )
            .map((path) => relative(SRC, path))
        expect(builders).toEqual([POLICY])
    })

    it('staff-policy.ts takes it from shared/mfa', () => {
        const source = readFileSync(join(SRC, POLICY), 'utf8')
        expect(source).toMatch(/import \{[^}]*\bstaffMfaPolicy\b[^}]*\} from 'shared\/mfa'/)
    })
})

// The freshness and recovery checks of shared/mfa take an instant and a window in
// Seconds, as the staff policy does. The calls behind `() =>` never run.
describe('shared/mfa time checks', () => {
    it('isFresh / isActiveRecovery take UnixMs and Seconds', () => {
        const auth = sessionAuthOf(undefined)
        const typeCases = (): unknown[] => [
            isFresh(auth, 'otp', nowUnixMs(), seconds(300)),
            isActiveRecovery(auth, nowUnixMs()),
            // @ts-expect-error a bare window names no unit
            isFresh(auth, 'otp', nowUnixMs(), 300),
            // @ts-expect-error a window in milliseconds is not one in seconds
            isFresh(auth, 'otp', nowUnixMs(), ms(300_000)),
            // @ts-expect-error Date.now() is no UnixMs until it is branded
            isActiveRecovery(auth, Date.now()),
        ]
        expect(typeof typeCases).toBe('function')
        expect(isFresh(auth, 'otp', nowUnixMs(), seconds(300))).toBe(false)
    })
})
