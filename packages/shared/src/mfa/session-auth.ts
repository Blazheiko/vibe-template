// feat-245 (docs/plan/passkeys-mfa-plan.md, Р1, Р2): how a signed-in session was authenticated.
// Three separate things: the level the session was created with (never raised afterwards), the
// freshness of each method proven in it (sign-in or step-up) and the recovery state. Plain data,
// no schema library: the frontend reads `recovery` from main/init.

import { diffMs, toMs, unixMs, type Seconds, type UnixMs } from '../brand/index.js'

/** A method of a sign-in or a step-up, as stored in the session (`amr`, `verified`). */
export const AUTH_METHOD_REFS = ['pwd', 'oauth', 'otp', 'webauthn', 'recovery'] as const
export type AuthMethodRef = (typeof AUTH_METHOD_REFS)[number]

/** A method whose freshness is tracked (a recovery code is never a step-up, Р3). */
export type VerifiedMethodRef = Exclude<AuthMethodRef, 'recovery'>

/** What a client may present as a step-up proof (Р3). */
export const PROOF_METHODS = ['password', 'totp', 'webauthn'] as const
export type ProofMethod = (typeof PROOF_METHODS)[number]

export const PROOF_METHOD_REF: Readonly<Record<ProofMethod, VerifiedMethodRef>> = {
    password: 'pwd',
    totp: 'otp',
    webauthn: 'webauthn',
}

/** A second factor a recovery session may install to replace a lost one (Р8). */
export type FactorKind = 'totp' | 'webauthn'

export interface RecoveryState {
    startedAt: string
    /** startedAt + MFA_RECOVERY_WINDOW_SECONDS; absolute, never extended. */
    expiresAt: string
    /** The new factor version installed in this recovery session (state R+). */
    replacementFactor?: { kind: FactorKind; id: string; at: string }
}

export interface SessionAuthState {
    v: 1
    /** The methods of the sign-in that created the session. */
    amr: AuthMethodRef[]
    /** 2 only when the sign-in proved TOTP or a passkey; never raised afterwards. */
    aal: 1 | 2
    authenticatedAt: string
    /** The last time each method was proven in this session (ISO). */
    verified: Partial<Record<VerifiedMethodRef, string>>
    recovery?: RecoveryState
}

/** A session stored before feat-245 has no `auth`: level 1, nothing fresh (Р2). */
export const LEGACY_SESSION_AUTH: Readonly<SessionAuthState> = Object.freeze({
    v: 1,
    amr: [],
    aal: 1,
    authenticatedAt: new Date(0).toISOString(),
    verified: {},
})

export const sessionAuthOf = (auth: SessionAuthState | undefined | null): SessionAuthState =>
    auth ?? LEGACY_SESSION_AUTH

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)

const isAuthMethodRef = (value: unknown): value is AuthMethodRef =>
    (AUTH_METHOD_REFS as readonly unknown[]).includes(value)

const isFactorKind = (value: unknown): value is FactorKind =>
    value === 'totp' || value === 'webauthn'

const isRecoveryState = (value: unknown): value is RecoveryState => {
    if (!isPlainObject(value)) return false
    if (typeof value['startedAt'] !== 'string' || typeof value['expiresAt'] !== 'string') {
        return false
    }
    const factor = value['replacementFactor']
    return (
        factor === undefined ||
        (isPlainObject(factor) &&
            isFactorKind(factor['kind']) &&
            typeof factor['id'] === 'string' &&
            typeof factor['at'] === 'string')
    )
}

/**
 * feat-315: the shape of a stored auth state (a session record, the plan of an MFA ticket),
 * checked when it is read back from Redis: a reader treats a record of another shape as gone.
 * The times stay strings here; their readers parse them (`isFresh`, `isActiveRecovery`).
 */
export function isSessionAuthState(value: unknown): value is SessionAuthState {
    if (!isPlainObject(value)) return false
    const { v, amr, aal, authenticatedAt, verified, recovery } = value
    return (
        v === 1 &&
        Array.isArray(amr) &&
        amr.every(isAuthMethodRef) &&
        (aal === 1 || aal === 2) &&
        typeof authenticatedAt === 'string' &&
        isPlainObject(verified) &&
        Object.entries(verified).every(
            ([method, at]) =>
                isAuthMethodRef(method) && method !== 'recovery' && typeof at === 'string',
        ) &&
        (recovery === undefined || isRecoveryState(recovery))
    )
}

const timeOf = (iso: string | undefined): UnixMs | null => {
    if (iso === undefined) return null
    const at = Date.parse(iso)
    return Number.isFinite(at) ? unixMs(at) : null
}

/** How far ahead of `now` a mark may be and still count (clock skew between instances). */
export const MARK_CLOCK_SKEW_MS = 60_000

/**
 * Whether `method` was proven in this session within `windowSeconds` before `now`. A mark in the
 * future (clock skew between instances) counts as fresh only up to one minute ahead.
 */
export function isFresh(
    auth: SessionAuthState,
    method: VerifiedMethodRef,
    now: UnixMs,
    windowSeconds: Seconds,
): boolean {
    const at = timeOf(auth.verified[method])
    if (at === null) return false
    if (at > now + MARK_CLOCK_SKEW_MS) return false
    return diffMs(now, at) <= toMs(windowSeconds)
}

/**
 * The latest mark of any of `methods`, in ms, or null. With `now`, a mark more than
 * `MARK_CLOCK_SKEW_MS` in the future does not count (as in `isFresh`).
 */
export function latestMark(
    auth: SessionAuthState,
    methods: readonly VerifiedMethodRef[],
    now?: UnixMs,
): UnixMs | null {
    let latest: UnixMs | null = null
    for (const method of methods) {
        const at = timeOf(auth.verified[method])
        if (at === null) continue
        if (now !== undefined && at > now + MARK_CLOCK_SKEW_MS) continue
        if (latest === null || at > latest) latest = at
    }
    return latest
}

/** Whether the session is a recovery session that has not expired yet. */
export function isActiveRecovery(auth: SessionAuthState, now: UnixMs): boolean {
    if (auth.recovery === undefined) return false
    const expiresAt = timeOf(auth.recovery.expiresAt)
    return expiresAt !== null && now < expiresAt
}

/** `auth` with `method` proven at `at` (a step-up). */
export const withVerified = (
    auth: SessionAuthState,
    method: VerifiedMethodRef,
    at: string,
): SessionAuthState => ({ ...auth, verified: { ...auth.verified, [method]: at } })

/** `auth` of a recovery session that installed the new factor version `id` (state R+). */
export const withReplacementFactor = (
    auth: SessionAuthState,
    replacementFactor: NonNullable<RecoveryState['replacementFactor']>,
): SessionAuthState =>
    auth.recovery === undefined
        ? auth
        : { ...auth, recovery: { ...auth.recovery, replacementFactor } }

/**
 * Merges two states of the same session (Р2, updateSessionAuth): each freshness mark is the
 * later of both, and a recovery state removed in `current` is not brought back by `next`.
 */
export function mergeSessionAuth(
    current: SessionAuthState,
    next: SessionAuthState,
): SessionAuthState {
    const verified: Partial<Record<VerifiedMethodRef, string>> = { ...current.verified }
    for (const [method, at] of Object.entries(next.verified) as [VerifiedMethodRef, string][]) {
        const before = timeOf(verified[method])
        const after = timeOf(at)
        if (after !== null && (before === null || after > before)) verified[method] = at
    }
    const merged: SessionAuthState = {
        v: 1,
        amr: current.amr,
        aal: current.aal,
        authenticatedAt: current.authenticatedAt,
        verified,
    }
    if (current.recovery !== undefined && next.recovery !== undefined) {
        merged.recovery = {
            startedAt: current.recovery.startedAt,
            expiresAt: current.recovery.expiresAt,
            ...(next.recovery.replacementFactor !== undefined
                ? { replacementFactor: next.recovery.replacementFactor }
                : current.recovery.replacementFactor !== undefined
                  ? { replacementFactor: current.recovery.replacementFactor }
                  : {}),
        }
    }
    return merged
}
