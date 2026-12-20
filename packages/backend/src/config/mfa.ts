import { hkdfSync } from 'node:crypto'
import { seconds } from 'shared/brand'
import { env } from 'node:process'

import type { StaffFactorMode } from 'shared/mfa'

import appConfig from '#config/app.js'
import { createEnvReader } from '#vendor/utils/env/env-reader.js'
import { declareEnv } from '#vendor/utils/env/env-semantics.js'
import { KEY_BYTES, parseKeyList } from '#vendor/utils/crypto/key-list.js'
import type { SecretKey } from '#vendor/utils/crypto/secret-box.js'

// The windows of the MFA flows and
// the keys that encrypt the TOTP secrets at rest.

/** A key of MFA_ENCRYPTION_KEYS: the id stored next to every ciphertext, and the key. */
export type MfaEncryptionKey = SecretKey

/** The id of the key derived from APP_KEY outside production (no MFA_ENCRYPTION_KEYS). */
export const DEV_KEY_ID = 'dev'

/**
 * The key a non-production start derives from APP_KEY when MFA_ENCRYPTION_KEYS is empty. mfa:keys
 *  keeps it as a reading key when it writes a first value, so the TOTP secrets sealed
 * with it stay readable.
 */
export function deriveDevMfaKey(appKey: string): Buffer {
    return Buffer.from(hkdfSync('sha256', appKey, '', 'mfa-encryption-key-v1', KEY_BYTES))
}

export interface ParsedMfaKeys {
    keys: MfaEncryptionKey[]
    /** True when the keys were derived from APP_KEY (development only). */
    derived: boolean
    error: string | null
}

/**
 * MFA_ENCRYPTION_KEYS: `<keyId>:<base64 of 32 bytes>[,…]`, the first one writes, every one reads.
 * Required in a production-like environment; elsewhere a key is derived from APP_KEY so a local
 * setup works without it (a warning is logged at start).
 */
export function parseMfaEncryptionKeys(
    raw: string | undefined,
    context: { isProductionLike: boolean; appKey: string | undefined },
): ParsedMfaKeys {
    const value = raw?.trim() ?? ''
    if (value === '') {
        if (context.isProductionLike) {
            return {
                keys: [],
                derived: false,
                error: 'MFA_ENCRYPTION_KEYS is required in a production-like environment',
            }
        }
        // No key at all: the TOTP flows answer 503 until one is configured (createSecretBox
        // refuses an empty list); the rest of a local setup still starts.
        if (context.appKey === undefined || context.appKey === '') {
            return { keys: [], derived: false, error: null }
        }
        return {
            keys: [{ id: DEV_KEY_ID, key: deriveDevMfaKey(context.appKey) }],
            derived: true,
            error: null,
        }
    }

    const parsed = parseKeyList('MFA_ENCRYPTION_KEYS', value)
    return { keys: parsed.keys, derived: false, error: parsed.error }
}

/**
 * MFA_STAFF_FACTOR, `any` (TOTP or a passkey, the default) or
 * `passkey` (phishing-resistant: only a passkey). The passkey mode also needs a usable WebAuthn
 * configuration; validateRuntimeConfig checks that.
 */
export function parseStaffFactor(raw: string | undefined): {
    mode: StaffFactorMode
    error: string | null
} {
    const value = (raw ?? '').trim()
    if (value === '' || value === 'any') return { mode: 'any', error: null }
    if (value === 'passkey') return { mode: 'passkey', error: null }
    return { mode: 'any', error: `MFA_STAFF_FACTOR must be "any" or "passkey", got "${value}"` }
}

// The empty-value semantics of each variable (vendor/utils/env/env-semantics.ts). An empty
// MFA_ENCRYPTION_KEYS is a key derived from APP_KEY outside production and an error in
// production (parseMfaEncryptionKeys).
export const MFA_ENV_SPEC = declareEnv({
    MFA_ENCRYPTION_KEYS: 'default',
    AUTH_REAUTH_WINDOW_SECONDS: 'default',
    MFA_RECOVERY_WINDOW_SECONDS: 'default',
    MFA_TICKET_TTL_SECONDS: 'default',
    MFA_RESERVATION_TTL_SECONDS: 'default',
    MFA_REQUIRED_FOR_STAFF: 'default',
    MFA_STAFF_FACTOR: 'default',
    MFA_STAFF_FACTOR_MAX_AGE_HOURS: 'default',
})

const reader = createEnvReader(env, MFA_ENV_SPEC)
const staffFactor = parseStaffFactor(reader.optional('MFA_STAFF_FACTOR'))
const parsedKeys = parseMfaEncryptionKeys(reader.optional('MFA_ENCRYPTION_KEYS'), {
    isProductionLike: appConfig.isProductionLike,
    appKey: appConfig.key,
})

export default Object.freeze({
    encryptionKeys: parsedKeys.keys,
    /** The keys were derived from APP_KEY because MFA_ENCRYPTION_KEYS is not set (development). */
    encryptionKeysDerived: parsedKeys.derived,
    /** A step-up proof counts this long, in seconds (AUTH_REAUTH_WINDOW_SECONDS, default 300). */
    reauthWindowSeconds: seconds(
        reader.int('AUTH_REAUTH_WINDOW_SECONDS', 300, { min: 30, max: 3600 }),
    ),
    /** A recent OAuth sign-in stands for a proof this long, in seconds. */
    oauthRecentSeconds: seconds(600),
    /** Absolute lifetime of a recovery session (MFA_RECOVERY_WINDOW_SECONDS, default 900). */
    recoveryWindowSeconds: seconds(
        reader.int('MFA_RECOVERY_WINDOW_SECONDS', 900, { min: 60, max: 3600 }),
    ),
    /** Lifetime of a second-step ticket (MFA_TICKET_TTL_SECONDS, default 300). */
    ticketTtlSeconds: seconds(reader.int('MFA_TICKET_TTL_SECONDS', 300, { min: 60, max: 1800 })),
    /** An attempt holds its place in the ticket this long (MFA_RESERVATION_TTL_SECONDS, 30). */
    reservationTtlSeconds: seconds(
        reader.int('MFA_RESERVATION_TTL_SECONDS', 30, { min: 5, max: 300 }),
    ),
    /** A TOTP setup stays confirmable this long, in seconds. */
    totpEnrollmentTtlSeconds: seconds(600),
    /**
     * A staff role needs a second factor and a recent proof of it to use
     * staff permissions, and a staff role is given only to an account with a factor
     * (MFA_REQUIRED_FOR_STAFF, on by default; `false` only for a transition).
     */
    requiredForStaff: reader.bool('MFA_REQUIRED_FOR_STAFF', true),
    /** Which factor a staff role needs (MFA_STAFF_FACTOR): `any` (TOTP or a passkey) or `passkey`. */
    staffFactor: staffFactor.mode,
    /** A staff session's factor proof counts this long (MFA_STAFF_FACTOR_MAX_AGE_HOURS, 12). */
    staffFactorMaxAgeHours: reader.int('MFA_STAFF_FACTOR_MAX_AGE_HOURS', 12, { min: 1, max: 168 }),
    // Last: the reads above have run, so the reader holds every problem.
    configError: parsedKeys.error ?? staffFactor.error ?? reader.error,
})
