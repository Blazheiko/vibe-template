import { readonly, ref, type Ref } from 'vue'
import { authApi } from '@/utils/api'

// feat-351 (Р1): the phone capabilities of the backend (GET /auth/methods). Module-level: loaded
// once per page and shared by every caller. Fail closed: until the answer, and after an error,
// nothing phone-related is offered.

export interface AuthMethods {
    /** Sign-in by number and password. */
    phonePasswordLogin: boolean
    /** Everything that sends a code: registration, reset by SMS, linking a phone. */
    phoneSms: boolean
}

export type AuthMethodsStatus = 'idle' | 'loading' | 'ready' | 'failed'

export const AUTH_METHODS_TIMEOUTS = {
    /** The request itself: a request that hangs ends as `failed`, so the retries below run. */
    requestMs: 8000,
    /** One retry after a failure, without a new call of the composable. */
    retryMs: 3000,
} as const

const CLOSED: AuthMethods = { phonePasswordLogin: false, phoneSms: false }

const methods = ref<AuthMethods>({ ...CLOSED })
const status = ref<AuthMethodsStatus>('idle')
let inFlight: Promise<void> | null = null
let retryTimer: ReturnType<typeof setTimeout> | null = null
let timedRetryUsed = false
let listening = false

const retryNow = (): void => {
    if (status.value === 'failed') void load()
}

const stopRetrying = (): void => {
    if (retryTimer !== null) clearTimeout(retryTimer)
    retryTimer = null
    timedRetryUsed = false
    if (listening) {
        window.removeEventListener('focus', retryNow)
        window.removeEventListener('online', retryNow)
        listening = false
    }
}

// After a failure: one timed retry, then a retry each time the window gets the focus back or
// the browser goes online, while the answer is still unknown.
const scheduleRetry = (): void => {
    if (!timedRetryUsed) {
        timedRetryUsed = true
        retryTimer = setTimeout(() => {
            retryTimer = null
            retryNow()
        }, AUTH_METHODS_TIMEOUTS.retryMs)
    }
    if (!listening) {
        window.addEventListener('focus', retryNow)
        window.addEventListener('online', retryNow)
        listening = true
    }
}

const request = async (): Promise<void> => {
    const controller = new AbortController()
    const timeout = setTimeout(() => {
        controller.abort()
    }, AUTH_METHODS_TIMEOUTS.requestMs)
    try {
        const { data, error } = await authApi.getAuthMethods({ signal: controller.signal })
        if (error === null && data?.status === 'success') {
            methods.value = { phonePasswordLogin: data.phonePasswordLogin, phoneSms: data.phoneSms }
            status.value = 'ready'
            stopRetrying()
            return
        }
    } catch (err: unknown) {
        console.error('Failed to load auth methods:', err)
    } finally {
        clearTimeout(timeout)
    }
    status.value = 'failed'
    scheduleRetry()
}

const load = (): Promise<void> => {
    if (inFlight !== null) return inFlight
    status.value = 'loading'
    inFlight = request().finally(() => {
        inFlight = null
    })
    return inFlight
}

/**
 * Resolves when the answer is known (or has failed), or at the end of `windowMs`, whichever comes
 * first. The window only bounds a wait of the caller; the request goes on and later callers see
 * its answer.
 */
const whenSettled = (windowMs: number): Promise<void> => {
    if (status.value === 'ready' || status.value === 'failed') return Promise.resolve()
    const pending = load()
    return new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, windowMs)
        void pending.finally(() => {
            clearTimeout(timer)
            resolve()
        })
    })
}

/** The phone capabilities; the first call starts the request. */
export function useAuthMethods(): {
    methods: Readonly<Ref<AuthMethods>>
    status: Readonly<Ref<AuthMethodsStatus>>
    whenSettled: (windowMs: number) => Promise<void>
} {
    if (status.value === 'idle') void load()
    return { methods: readonly(methods), status: readonly(status), whenSettled }
}

/** Test helper: forget the answer, the timers and the listeners. */
export function resetAuthMethods(): void {
    stopRetrying()
    methods.value = { ...CLOSED }
    status.value = 'idle'
    inFlight = null
}

/** Test helper: the answer is known and is `value`; no request is made. */
export function setAuthMethodsForTest(value: AuthMethods): void {
    stopRetrying()
    inFlight = null
    methods.value = { ...value }
    status.value = 'ready'
}
