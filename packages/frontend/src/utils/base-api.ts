import { buildUrl, mainContracts } from 'shared/contracts'
import { CsrfRejectReason } from 'shared/errors'
import { useEventBus } from './event-bus'
import {
    hasResponseError,
    isUnauthorizedError,
    normalizeResponseError,
} from './response-normalizer'
import type { ApiResponse, CsrfClientCode, HttpApiError } from './api-error'
import { apiPath } from './api-path'
import { isStaffApiRoute, isStaffMfaReason } from './staff-mfa'
import {
    confirmCsrfToken,
    enterReloading,
    getConfirmedUserId,
    getCsrfToken,
    getSessionState,
    normalizeCsrfToken,
    setSessionState,
    setUnconfirmedCsrfToken,
} from './csrf-token'

type HttpResponse = Record<string, unknown>

export interface HttpOptions {
    signal?: AbortSignal
    /**
     * How a 403 token_mismatch may be recovered. `public` is for auth requests an
     * anonymous visitor makes (login, register, password reset): they are repeated
     * only while the session is still anonymous. Everything else is `protected`
     * (the default): repeated only for the same user the request was made for.
     */
    csrfRecovery?: 'public' | 'protected'
    /**
     * Identity of the session after a successful response that carries no `user`:
     * `anonymous` for logout and logout-all.
     */
    sessionAfter?: 'anonymous'
    /**
     * feat-233 (Р9): the request renews the session it was sent from (password change, "end all
     * other sessions"). A 401 of another request sent from the session it replaces is stale, not a
     * lost session: see `isStaleUnauthorized`.
     */
    renewsSession?: boolean
    /**
     * feat-308: the request may sign in, replacing the session it was sent from with a new one
     * (password, registration, the second step, a passkey, a confirmed OAuth link). Like a renewal
     * and a sign-out it is ordered against main/init: see `replacesSession`.
     */
    signsIn?: boolean
}

interface ApiMethods {
    http: <T = HttpResponse>(
        method: string,
        route: string,
        body?: Record<string, unknown>,
        options?: HttpOptions,
    ) => Promise<ApiResponse<T>>
    upload: <T = HttpResponse>(
        method: string,
        route: string,
        formData: FormData,
        options?: HttpOptions,
    ) => Promise<ApiResponse<T>>
}

// `string & {}` keeps editor suggestions for the common methods.
type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH' | (string & {})

const parseResponseJson = async (response: Response): Promise<unknown> => {
    try {
        return await response.json()
    } catch {
        return null
    }
}

const normalizeUrl = (url: string): string => {
    if (url.endsWith('/')) {
        return url.slice(0, -1)
    }
    return url
}
// Empty by default: requests stay same-origin (the Vite proxy in dev, the backend
// that serves the SPA in production) instead of an example domain (code-issues item 59).
const BASE_URL = normalizeUrl(import.meta.env.VITE_BASE_URL ?? '')
// The transport calls main/init itself: the session refresh is what callApi's transport waits
// for, so it cannot go through callApi. Its path and method are still the contract's (feat-186).
const INIT_ROUTE = apiPath(buildUrl(mainContracts.init))
const INIT_METHOD = mainContracts.init.method.toUpperCase()

const eventBus = useEventBus()
const UNSAFE_METHODS = new Set(['post', 'put', 'patch', 'delete'])

const isUnsafeMethod = (method: HttpMethod): boolean => UNSAFE_METHODS.has(method.toLowerCase())

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)

const readUserId = (payload: unknown): string | null => {
    if (!isRecord(payload) || !isRecord(payload.user)) return null
    const id = payload.user.id
    return typeof id === 'string' || typeof id === 'number' ? String(id) : null
}

// The user the UI currently shows. App.vue points it at the user store; until then
// the owner of the confirmed token stands in.
let currentUserId: () => string | null = getConfirmedUserId
export const setCurrentUserIdProvider = (provider: () => string | null): void => {
    currentUserId = provider
}

let reloadPage: () => void = () => {
    window.location.reload()
}
export const setReloadHandler = (handler: () => void): void => {
    reloadPage = handler
}

/**
 * The session changed owner under the UI. Rebuilding every store by hand would
 * miss some state of the previous user, so the page reloads; until it does,
 * nothing is sent.
 */
const onAccountChanged = (): void => {
    enterReloading()
    reloadPage()
}

// --- session renewal (feat-233, Р9) -------------------------------------------------------
//
// A renewal deletes the session it was sent from and issues a new one. Another request sent from
// the old session meanwhile (a double click, a page that loads its data) gets a 401: its session
// really is gone, but the user is not signed out. Such a 401 is stale when the CSRF token it was
// sent with is one a renewal replaced; it then reaches its caller as `session_renewed` instead of
// signing the user out, and a safe GET is sent once more with the new session. A 401 that arrives
// while a renewal is in flight waits for it, so the order of the answers does not matter. When the
// renewal fails (sessionRenewed: false, a network error, its own 401) no token is replaced, and the
// waiting 401s sign the user out as usual.

/**
 * Requests of one kind in flight. `idle()` is one promise per busy period, shared by every waiter
 * and settled when the last request ends: waiting adds no timer or listener of its own.
 */
const createInFlightTracker = () => {
    let count = 0
    let idle: Promise<void> = Promise.resolve()
    let settle: (() => void) | null = null
    return {
        count: (): number => count,
        idle: (): Promise<void> => idle,
        /** Marks one request in flight; the returned function ends it (once). */
        begin: (): (() => void) => {
            if (count === 0) {
                idle = new Promise((resolve) => {
                    settle = resolve
                })
            }
            count += 1
            let ended = false
            return () => {
                if (ended) return
                ended = true
                count -= 1
                if (count === 0) {
                    settle?.()
                    settle = null
                }
            }
        },
    }
}

const renewals = createInFlightTracker()
/** CSRF tokens of sessions a renewal replaced in this page. */
const renewedFrom = new Set<string>()

// A renewal's own 401 never waits for itself, nor does a 401 that cannot be stale.
const isStaleUnauthorized = async (
    sentToken: string | null,
    options: HttpOptions,
): Promise<boolean> => {
    if (options.renewsSession !== true && renewals.count() > 0) await renewals.idle()
    return sentToken !== null && renewedFrom.has(sentToken)
}

// --- session replacements and main/init (feat-308) ------------------------------------------
//
// main/init answers a session cookie that no longer opens with a new anonymous cookie (the session
// bootstrap). Read while a request of this page replaces the session (a renewal, a sign-out, a
// sign-in), that cookie could land over the one the replacement issues. So main/init does not go
// out while a replacement is in flight, and a replacement first waits for the main/init requests
// already out. Both kinds always settle: a replacement has its own fetch timeout
// (replacementTimeoutMs), main/init its own (refreshTimeoutMs). So each side waits for the other
// fully, honouring only the caller's abort signal. Two tabs of one browser are not ordered.

const replacesSession = (options: HttpOptions): boolean =>
    options.renewsSession === true ||
    options.sessionAfter === 'anonymous' ||
    options.signsIn === true

const replacements = createInFlightTracker()

/** main/init requests of this page in flight (the session refresh and the app's own init). */
const initsInFlight = new Set<Promise<unknown>>()

// A replacement that hangs must not keep main/init out for good: past this its fetch is aborted.
let replacementTimeoutMs = 30_000
export const setReplacementTimeout = (ms: number): void => {
    replacementTimeoutMs = ms
}

/**
 * `signal` with a time limit: aborted on the caller's abort or after `ms`. `done` releases the
 * timer and the listener once the request has answered.
 */
const withTimeout = (
    signal: AbortSignal | null | undefined,
    ms: number,
): { signal: AbortSignal; done: () => void } => {
    const controller = new AbortController()
    const abort = (): void => {
        controller.abort()
    }
    const timer = setTimeout(abort, ms)
    if (signal?.aborted === true) abort()
    else signal?.addEventListener('abort', abort, { once: true })
    return {
        signal: controller.signal,
        done: () => {
            clearTimeout(timer)
            signal?.removeEventListener('abort', abort)
        },
    }
}

/**
 * Sends main/init (`start`) once no replacement is in flight. After the last wait the check and
 * the registration in `initsInFlight` are one synchronous step: a replacement that begins
 * afterwards always sees this request. Null when the caller aborted.
 */
const startInit = async (
    start: () => Promise<Response>,
    signal: AbortSignal | undefined,
): Promise<Response | null> => {
    while (replacements.count() > 0) {
        if ((await waitUnlessAborted(replacements.idle(), signal)) === ABORTED) return null
    }
    if (signal?.aborted === true) return null
    const request = start()
    initsInFlight.add(request)
    const forget = (): void => {
        initsInFlight.delete(request)
    }
    request.then(forget, forget)
    return request
}

type SendResult<T> =
    | { response: ApiResponse<T>; tokenMismatch: false; staleUnauthorized?: boolean }
    | { response: { data: T | null; error: HttpApiError }; tokenMismatch: true }

const abortedResult = <T>(): SendResult<T> => ({
    response: { data: null, error: abortedError() },
    tokenMismatch: false,
})

/**
 * Sends a request that replaces the session: main/init waits from now until it has answered. It
 * first waits for the main/init requests already out (each ends within its own timeout), unless
 * the caller aborts. A renewal counts as in flight for the stale-401 logic only while it is sent.
 */
const sendReplacing = async <T>(
    sendIt: () => Promise<SendResult<T>>,
    options: HttpOptions,
): Promise<SendResult<T>> => {
    const signal = options.signal ?? undefined
    const endReplacement = replacements.begin()
    try {
        while (initsInFlight.size > 0) {
            const waited = await waitUnlessAborted(Promise.allSettled([...initsInFlight]), signal)
            if (waited === ABORTED) return abortedResult()
        }
        if (signal?.aborted === true) return abortedResult()
        const endRenewal = options.renewsSession === true ? renewals.begin() : null
        try {
            return await sendIt()
        } finally {
            endRenewal?.()
        }
    } finally {
        endReplacement()
    }
}

type RefreshResult = { ok: true; token: string; userId: string | null } | { ok: false }

let refreshInFlight: Promise<RefreshResult> | null = null

// A hanging main/init must not hold every later mutation: past this the refresh
// counts as failed (the session stays unverified).
let refreshTimeoutMs = 10_000
export const setRefreshTimeout = (ms: number): void => {
    refreshTimeoutMs = ms
}

/**
 * Asks main/init whose session the cookie holds. Silent: it emits no events and
 * redirects nowhere; the caller decides per request. Single-flight, and cleared
 * once settled (success or not) so the next action can try again.
 */
const refreshSession = (): Promise<RefreshResult> => {
    if (refreshInFlight !== null) return refreshInFlight
    setSessionState('reconciling')
    refreshInFlight = (async (): Promise<RefreshResult> => {
        try {
            // Waits for a replacement in flight (it ends within its own timeout); then the limit
            // applies to main/init itself.
            const response = await startInit(
                () =>
                    fetch(`${BASE_URL}${INIT_ROUTE}`, {
                        method: INIT_METHOD,
                        headers: { 'Content-Type': 'application/json' },
                        credentials: 'include',
                        signal: AbortSignal.timeout(refreshTimeoutMs),
                    }),
                undefined,
            )
            if (response === null) return { ok: false }
            const payload = await parseResponseJson(response)
            const token = normalizeCsrfToken(isRecord(payload) ? payload.csrfToken : undefined)
            if (token === null) return { ok: false }
            if (response.status === 401) return { ok: true, token, userId: null }
            const userId = readUserId(payload)
            if (response.ok && !hasResponseError(payload) && userId !== null) {
                return { ok: true, token, userId }
            }
            return { ok: false }
        } catch {
            return { ok: false }
        }
    })()
    void refreshInFlight.then((result) => {
        if (!result.ok) setSessionState('diverged')
    })
    const settled = refreshInFlight
    void settled.finally(() => {
        if (refreshInFlight === settled) refreshInFlight = null
    })
    return settled
}

type Decision =
    | { kind: 'send'; token: string }
    | { kind: 'reject'; clientCode: CsrfClientCode }
    | { kind: 'unauthorized' }

/** What a refreshed session allows for a request made while the UI showed `expectedUserId`. */
const decide = (
    result: RefreshResult,
    expectedUserId: string | null,
    recovery: 'public' | 'protected',
): Decision => {
    if (getSessionState() === 'reloading') {
        return { kind: 'reject', clientCode: 'account_changed' }
    }
    if (!result.ok) return { kind: 'reject', clientCode: 'session_unverified' }

    // A protected request needs a signed-in session; a public one runs in whatever
    // session the UI shows (anonymous for login, signed in for verify-email).
    // Either way the session must still belong to the user the request was made for.
    if (recovery === 'protected' && result.userId === null) {
        confirmCsrfToken(result.token, null)
        setSessionState('synced')
        return { kind: 'unauthorized' }
    }
    if (result.userId === expectedUserId) {
        return confirmAndSend(result)
    }
    onAccountChanged()
    return { kind: 'reject', clientCode: 'account_changed' }
}

const confirmAndSend = (result: { token: string; userId: string | null }): Decision => {
    confirmCsrfToken(result.token, result.userId)
    setSessionState('synced')
    return { kind: 'send', token: result.token }
}

/**
 * Gate for unsafe requests: the token they would send must belong to the user the
 * UI shows. Returns the token to send (or null when there is none yet), or why
 * the request must not go out.
 */
const gate = async (
    expectedUserId: string | null,
    recovery: 'public' | 'protected',
    signal: AbortSignal | undefined,
): Promise<Decision | { kind: 'send'; token: string | null } | { kind: 'aborted' }> => {
    const state = getSessionState()
    if (state === 'reloading') return { kind: 'reject', clientCode: 'account_changed' }
    if (state === 'synced') {
        const token = getCsrfToken()
        // A token confirmed for someone else (e.g. the app's own main/init already
        // saw the account another tab signed in) must not sign a request the UI made
        // for its user.
        if (token !== null && getConfirmedUserId() !== expectedUserId) {
            onAccountChanged()
            return { kind: 'reject', clientCode: 'account_changed' }
        }
        return { kind: 'send', token }
    }
    // reconciling waits for the refresh in flight; diverged starts a new one.
    const result = await waitUnlessAborted(refreshSession(), signal)
    if (result === ABORTED) return { kind: 'aborted' }
    return decide(result, expectedUserId, recovery)
}

const ABORTED = Symbol('aborted')

/**
 * Waits for `promise` unless the caller aborts (checked up front too); what is waited for goes on.
 * The one wait helper of this module: everything waited for here settles by itself (a timeout of
 * its own at the latest).
 */
const waitUnlessAborted = <T>(
    promise: Promise<T>,
    signal: AbortSignal | undefined,
): Promise<T | typeof ABORTED> => {
    if (signal === undefined) return promise
    if (signal.aborted) return Promise.resolve(ABORTED)
    return new Promise((resolve) => {
        const onAbort = () => {
            resolve(ABORTED)
        }
        signal.addEventListener('abort', onAbort, { once: true })
        void promise.then((value) => {
            signal.removeEventListener('abort', onAbort)
            resolve(value)
        })
    })
}

const abortedError = (): HttpApiError => ({ transportCode: 0, message: 'Request aborted' })

const localError = (clientCode: CsrfClientCode): HttpApiError => ({
    clientCode,
    transportCode: 0,
    message:
        clientCode === 'account_changed'
            ? 'The account changed in another tab'
            : 'Could not verify the session. Please try again.',
})

const send = async <T>(
    method: HttpMethod,
    route: string,
    buildInit: (headers: Record<string, string>) => RequestInit,
    token: string | null,
    options: HttpOptions,
    networkMessage: string,
): Promise<SendResult<T>> => {
    const headers: Record<string, string> = {}
    if (isUnsafeMethod(method) && token !== null) {
        headers['X-CSRF-Token'] = token
    }
    // Owner of the token sent: a 2xx proves the session is still theirs.
    const sentFor = token !== null && token === getCsrfToken() ? getConfirmedUserId() : undefined
    // The session this request goes out from, whatever its method (feat-233).
    const sentToken = getCsrfToken()

    try {
        const isInit = route === INIT_ROUTE && method.toUpperCase() === INIT_METHOD
        // feat-308: main/init and a replacement of the session each end within a time limit of
        // their own, so the other side can wait for them fully.
        const limitMs = isInit
            ? refreshTimeoutMs
            : replacesSession(options)
              ? replacementTimeoutMs
              : undefined
        const start = async (): Promise<Response> => {
            const init = buildInit(headers)
            if (limitMs === undefined) return fetch(`${BASE_URL}${route}`, init)
            const limited = withTimeout(init.signal, limitMs)
            try {
                return await fetch(`${BASE_URL}${route}`, { ...init, signal: limited.signal })
            } finally {
                limited.done()
            }
        }
        const response = isInit
            ? await startInit(start, options.signal ?? undefined)
            : await start()
        if (response === null) return abortedResult()
        const responseData = await parseResponseJson(response)
        const failed = !response.ok || hasResponseError(responseData)
        const csrfToken = isRecord(responseData) ? responseData.csrfToken : undefined

        if (isInit) {
            // init says whose session it is: 401 → anonymous, 200 → its user.
            if (response.status === 401) {
                confirmCsrfToken(csrfToken, null)
            } else if (!failed && readUserId(responseData) !== null) {
                confirmCsrfToken(csrfToken, readUserId(responseData))
            }
        } else if (!failed) {
            const renewedToken = normalizeCsrfToken(csrfToken)
            if (
                options.renewsSession === true &&
                sentToken !== null &&
                renewedToken !== null &&
                renewedToken !== sentToken
            ) {
                renewedFrom.add(sentToken)
            }
            const userId = readUserId(responseData)
            if (userId !== null) {
                confirmCsrfToken(csrfToken, userId)
            } else if (options.sessionAfter === 'anonymous') {
                confirmCsrfToken(csrfToken, null)
            } else if (sentFor !== undefined) {
                confirmCsrfToken(csrfToken, sentFor)
            } else {
                setUnconfirmedCsrfToken(csrfToken)
            }
        } else {
            setUnconfirmedCsrfToken(csrfToken)
        }

        const fallbackMessage =
            response.status === 422
                ? 'Validation Error'
                : response.status === 401
                  ? 'Unauthorized'
                  : `HTTP error! status: ${response.status}`

        if (failed) {
            const normalizedError = normalizeResponseError(
                responseData,
                fallbackMessage,
                response.status,
            )
            const tokenMismatch =
                normalizedError.code === 'csrf_invalid' &&
                isRecord(responseData) &&
                responseData.reason === CsrfRejectReason.TokenMismatch

            const failure: { data: T; error: HttpApiError } = {
                data: responseData as T,
                error: {
                    code: normalizedError.code,
                    transportCode: normalizedError.transportCode,
                    message: normalizedError.message,
                },
            }

            // feat-247 (Р10): the admin area refused a staff role for the staff MFA rule.
            const reason = isRecord(responseData) ? responseData.reason : undefined
            if (response.status === 403 && isStaffMfaReason(reason) && isStaffApiRoute(route)) {
                eventBus.emit('staff_mfa_refused', reason)
            }

            // A 401 of a request that runs without a session of its own (sign-in, registration,
            // a mailed link) is the answer for the form that sent it, not a lost session.
            if (
                options.csrfRecovery !== 'public' &&
                isUnauthorizedError(responseData, normalizedError.transportCode)
            ) {
                if (await isStaleUnauthorized(sentToken, options)) {
                    failure.error.clientCode = 'session_renewed'
                    return { response: failure, tokenMismatch: false, staleUnauthorized: true }
                }
                eventBus.emit('unauthorized')
            }

            return tokenMismatch
                ? { response: failure, tokenMismatch: true }
                : { response: failure, tokenMismatch: false }
        }

        return { response: { data: responseData as T, error: null }, tokenMismatch: false }
    } catch (error: unknown) {
        console.error('Network error:', error)
        return {
            response: {
                data: null,
                error: {
                    transportCode: 0,
                    message: error instanceof Error ? error.message : networkMessage,
                },
            },
            tokenMismatch: false,
        }
    }
}

/**
 * Sends a request. A read goes out as it is (once more when its 401 is stale, feat-233). A change
 * passes the session gate first and, on a 403 token_mismatch, is repeated at most once with the
 * token of a refreshed session that still belongs to the same user; origin_mismatch and
 * fetch_site_* are never repeated: a fresh token cannot fix them. A change that replaces the
 * session is ordered against main/init (`sendReplacing`).
 */
const request = async <T>(
    method: HttpMethod,
    route: string,
    buildInit: (headers: Record<string, string>) => RequestInit,
    options: HttpOptions,
    networkMessage: string,
): Promise<ApiResponse<T>> => {
    if (!isUnsafeMethod(method)) {
        const first = await send<T>(method, route, buildInit, null, options, networkMessage)
        // feat-233: a read sent from a session a renewal replaced is sent once more, now from the
        // renewed session. A change is not repeated: its caller says "try again".
        if (first.tokenMismatch || first.staleUnauthorized !== true) return first.response
        return (await send<T>(method, route, buildInit, null, options, networkMessage)).response
    }

    const recovery = options.csrfRecovery ?? 'protected'
    const expectedUserId = currentUserId()

    const admission = await gate(expectedUserId, recovery, options.signal)
    if (admission.kind === 'aborted') return { data: null, error: abortedError() }
    if (admission.kind === 'reject') {
        return { data: null, error: localError(admission.clientCode) }
    }
    if (admission.kind === 'unauthorized') {
        eventBus.emit('unauthorized')
        return {
            data: null,
            error: { code: 'unauthorized', transportCode: 0, message: 'Unauthorized' },
        }
    }

    const sendWith = (token: string | null): Promise<SendResult<T>> => {
        const sendIt = () => send<T>(method, route, buildInit, token, options, networkMessage)
        return replacesSession(options) ? sendReplacing(sendIt, options) : sendIt()
    }
    const first = await sendWith(admission.token)
    if (!first.tokenMismatch) return first.response

    // The page is already reloading for another account: no new refresh.
    if (getSessionState() === 'reloading') {
        return {
            data: first.response.data,
            error: { ...first.response.error, clientCode: 'account_changed' },
        }
    }
    // feat-234: a change sent from a session that a renewal is replacing meets csrf_guard once
    // the old record is gone. main/init read now would see the anonymous session in between and
    // sign the user out; after the renewal it sees the renewed one (or, when the renewal failed,
    // no session, and the user is signed out as before). A renewal never waits for itself.
    if (options.renewsSession !== true && renewals.count() > 0) {
        if ((await waitUnlessAborted(renewals.idle(), options.signal)) === ABORTED) {
            return { data: null, error: abortedError() }
        }
    }
    const refreshed = await waitUnlessAborted(refreshSession(), options.signal)
    if (refreshed === ABORTED) return { data: null, error: abortedError() }
    const decision = decide(refreshed, expectedUserId, recovery)
    if (decision.kind === 'reject') {
        return {
            data: first.response.data,
            error: { ...first.response.error, clientCode: decision.clientCode },
        }
    }
    if (decision.kind === 'unauthorized') {
        eventBus.emit('unauthorized')
        return first.response
    }

    return (await sendWith(decision.token)).response
}

const api: ApiMethods = {
    http: async <T = HttpResponse>(
        method: HttpMethod,
        route: string,
        body: Record<string, unknown> = {},
        options: HttpOptions = {},
    ): Promise<ApiResponse<T>> => {
        const hasBody = method.toLowerCase() !== 'get' && method.toLowerCase() !== 'delete'
        return request<T>(
            method,
            route,
            (headers) => ({
                method,
                headers: { 'Content-Type': 'application/json', ...headers },
                ...(hasBody ? { body: JSON.stringify(body) } : {}),
                signal: options.signal ?? null,
                credentials: 'include',
            }),
            options,
            'Network error. Please try again later.',
        )
    },

    upload: async <T = HttpResponse>(
        method: HttpMethod,
        route: string,
        formData: FormData,
        options: HttpOptions = {},
    ): Promise<ApiResponse<T>> => {
        // The same FormData is sent again on a retry; the browser sets the
        // multipart Content-Type itself.
        return request<T>(
            method,
            route,
            (headers) => ({
                method,
                headers,
                body: formData,
                signal: options.signal ?? null,
                credentials: 'include',
            }),
            options,
            'Upload failed. Please try again later.',
        )
    },
}

export default api
