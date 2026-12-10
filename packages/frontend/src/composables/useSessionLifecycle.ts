import { useRouter } from 'vue-router'
import { LOGOUT_RETRY_REASON } from 'shared/errors'
import { authApi, mainApi } from '@/utils/api'
import type { ApiResponse } from '@/utils/api-error'
import { getErrorReason, isUnauthorizedError } from '@/utils/response-normalizer'
import { useUserStore } from '@/stores/user'
import { useWebSocketConnection } from '@/composables/useWebSocketConnection'
// @module-imports
import { useSupportModuleSessionReset } from '@/modules/support'
import { usePushModuleSessionHooks, usePushModuleSessionReset } from '@/modules/push'

/**
 * A 503 `logout_retry` means the server kept the session (a
 * role change or an MFA reset sent from it is still committing): the logout is sent again after a
 * pause, at most this many times.
 */
export const LOGOUT_RETRIES = 3
export const LOGOUT_RETRY_DELAY_MS = 1000
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** The fields a module adds to the logout request. */
export interface LogoutFields {
    pushEndpoint?: string | null
}

/** What a module does around a session; every step optional, each best effort. */
export interface ModuleSessionHooks {
    /** A signed-in session started in this tab (main/init answered). */
    start?: () => void
    /** Asked before the logout request: what it carries for the module. */
    logoutFields?: () => Promise<LogoutFields>
    /** After the server ended the session. */
    afterSignOut?: () => Promise<void>
}

/** A module step of the sign-out: its failure is logged and never holds the sign-out. */
const quietly = async (step: () => Promise<void>): Promise<void> => {
    try {
        await step()
    } catch (error) {
        console.error('Sign-out step error:', error)
    }
}

/** The modules of a session: what the slots below hold, or what a test passes instead. */
export interface SessionModules {
    readonly resets: readonly (() => void)[]
    readonly hooks: readonly ModuleSessionHooks[]
}

export const useSessionLifecycle = (modules?: SessionModules) => {
    const router = useRouter()
    // What a sign-out clears of each module.
    const slotResets = (): (() => void)[] => [
        // @module-slot session-reset
        useSupportModuleSessionReset(),
        usePushModuleSessionReset(),
    ]
    // What each module does at the start of a session and around a sign-out.
    const slotHooks = (): ModuleSessionHooks[] => [
        // @module-slot session-hooks
        usePushModuleSessionHooks(),
    ]
    const moduleResets = modules?.resets ?? slotResets()
    const moduleHooks = modules?.hooks ?? slotHooks()
    const userStore = useUserStore()
    const { websocketClose } = useWebSocketConnection()

    const resetSessionScopedState = () => {
        for (const reset of moduleResets) reset()
    }

    /** `returnTo`: the page to come back to after signing in again. */
    const redirectToLogin = async (returnTo?: string) => {
        resetSessionScopedState()
        websocketClose()
        userStore.clearUser()
        await router.push(
            returnTo === undefined ? '/login' : { path: '/login', query: { redirect: returnTo } },
        )
    }

    /**
     * A sign-out request repeated while the server answers `logout_retry`, or while it
     * meets a session a renewal replaced: `left` (the server ended the session), `kept` (it kept the
     * session through every repeat) or `unknown` (any other
     * failure, a lost answer included: the session may or may not have ended). Logged.
     */
    const sendSignOut = async (
        send: () => Promise<ApiResponse<unknown>>,
    ): Promise<'left' | 'kept' | 'unknown'> => {
        for (let attempt = 0; ; attempt++) {
            try {
                const { data, error } = await send()
                if (!error) return 'left'
                // Sent from a session a renewal (a password change) replaced meanwhile.
                // The renewed session is signed in and its cookie is in the browser: the sign-out
                // goes again, now from it. Never `left` while it may still be signed in.
                const renewed = error.clientCode === 'session_renewed'
                if (!renewed && getErrorReason(data) !== LOGOUT_RETRY_REASON) {
                    console.error(error)
                    return 'unknown'
                }
                if (renewed && attempt < LOGOUT_RETRIES) continue
            } catch (error) {
                console.error('Logout error:', error)
                return 'unknown'
            }
            if (attempt >= LOGOUT_RETRIES) return 'kept'
            await wait(LOGOUT_RETRY_DELAY_MS)
        }
    }

    /**
     * Whether the server kept the session through every repeat of the logout (`logout_retry`).
     * Any other failure leaves as before (the plain logout keeps this too). `pushEndpoint`: the
     * server deletes this browser's push record with the session, only when it really ended.
     */
    const sendLogout = async (fields: LogoutFields): Promise<'kept' | 'left'> =>
        (await sendSignOut(() => authApi.logout(fields.pushEndpoint ?? null))) === 'kept'
            ? 'kept'
            : 'left'

    /** Whether main/init sees no signed-in session any more (a 401); false when it cannot tell. */
    const sessionEnded = async (): Promise<boolean> => {
        try {
            const { data, error } = await mainApi.init()
            return error !== null && isUnauthorizedError(data, error.transportCode)
        } catch (error) {
            console.error('Session check error:', error)
            return false
        }
    }

    /**
     * Signs out and opens /login. Answers false when the server kept the session through every
     * repeat: the browser stays signed in and the caller tells the user the sign-out did
     * not finish. Push is best effort and bounded at every step: the request
     * names this browser's endpoint and the server deletes its record only with the session; the
     * browser's subscription goes once the sign-out went through. A kept session keeps both, so
     * push keeps working and nothing has to be put back.
     */
    const logout = async (): Promise<boolean> => {
        const fields: LogoutFields = {}
        for (const hooks of moduleHooks) {
            const ask = hooks.logoutFields
            if (ask !== undefined) {
                await quietly(async () => {
                    Object.assign(fields, await ask())
                })
            }
        }
        if ((await sendLogout(fields)) === 'kept') return false
        for (const hooks of moduleHooks) {
            if (hooks.afterSignOut !== undefined) await quietly(hooks.afterSignOut)
        }
        await redirectToLogin()
        return true
    }

    /** A signed-in session started in this tab: each module's start. */
    const startSessionScopedState = (): void => {
        for (const hooks of moduleHooks) hooks.start?.()
    }

    /**
     * Ends a recovery session. The
     * browser leaves for /login only once the end is confirmed: the server answered it, or, after
     * an unknown outcome (a lost answer, a 5xx), main/init sees no session any more. `kept` and
     * `unknown` leave the user where they are, signed in, for the caller to say so.
     */
    const finishRecovery = async (): Promise<'left' | 'kept' | 'unknown'> => {
        let outcome = await sendSignOut(() => authApi.recoveryFinish())
        if (outcome === 'unknown' && (await sessionEnded())) outcome = 'left'
        if (outcome === 'left') await redirectToLogin()
        return outcome
    }

    return {
        startSessionScopedState,
        resetSessionScopedState,
        redirectToLogin,
        logout,
        finishRecovery,
    }
}
