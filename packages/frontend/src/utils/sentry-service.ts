import type { App } from 'vue'
import { unref } from 'vue'
import type { Router } from 'vue-router'
import { i18n } from '@/plugins/i18n'
import type { ErrorReportContext, ErrorReporter, ErrorReportLevel } from '@/utils/error-reporter'
import { installE2eMountError } from '@/utils/e2e-mount-error'
import { sentryConfig } from './sentry-config'
import type * as SentrySdkModule from './sentry-sdk'
import type * as SentryReplayModule from './sentry-replay'

export type SentryContext = ErrorReportContext

export type SentryLevel = ErrorReportLevel

interface SentryScopeLike {
    setTag(key: string, value: string): void
    setExtra(key: string, value: unknown): void
}

interface SentryEventLike extends Record<string, unknown> {
    user?: unknown
    request?: {
        headers?: unknown
        data?: unknown
        url?: unknown
    }
    breadcrumbs?: (Record<string, unknown> | null)[]
    extra?: unknown
}

interface SentrySpanLike extends Record<string, unknown> {
    name?: unknown
    attributes?: Record<string, unknown>
}

interface SentryBreadcrumbLike extends Record<string, unknown> {
    data?: unknown
    message?: unknown
    category?: unknown
}

const URL_KEY_RE = /^(url|uri|href|from|to|path|fullPath)$/i
const SENSITIVE_KEY_RE = /password|token|secret|cookie|auth|api[_-]?key|bearer/i

// The SDK is a dynamic import, so a build or a page without Sentry never loads it.
// While it loads, the calls of the app wait in a bounded buffer and are replayed after
// `Sentry.init`; with Sentry off nothing is kept.
type SentrySdk = typeof SentrySdkModule
type SentryReplay = typeof SentryReplayModule

let Sentry: SentrySdk | null = null
let initInFlight: Promise<void> | null = null
let enabled = sentryConfig.enabled
let initialized = false
let boundRouter: Router | null = null

type Pending =
    | { kind: 'exception'; err: unknown; ctx?: SentryContext }
    | { kind: 'message'; message: string; level: SentryLevel; ctx?: SentryContext }
    | { kind: 'user'; user: { id: string } | null }

/** The most calls kept while the SDK loads; the oldest go first. */
export const PENDING_LIMIT = 50
const pending: Pending[] = []

const keep = (call: Pending): void => {
    pending.push(call)
    if (pending.length > PENDING_LIMIT) pending.shift()
}

/** Not on yet, but going to be: the calls wait for the SDK. */
const isLoading = (): boolean => enabled && !initialized

const onEarlyError = (event: ErrorEvent): void => {
    keep({ kind: 'exception', err: event.error ?? event.message })
}
const onEarlyRejection = (event: PromiseRejectionEvent): void => {
    keep({ kind: 'exception', err: event.reason })
}

const getRoutePath = (): string => {
    const currentRoute = boundRouter?.currentRoute.value
    return currentRoute?.path || currentRoute?.fullPath || '/'
}

const getRouteName = (): string => {
    const name = boundRouter?.currentRoute.value.name
    return name === undefined ? 'unknown' : String(name)
}

const getLocale = (): string => unref(i18n.global.locale)

const SENSITIVE_QUERY_PARAMS = new Set([
    'token',
    'code',
    'state',
    'access_token',
    'id_token',
    'secret',
])

const isSensitiveQueryParam = (name: string): boolean =>
    SENSITIVE_QUERY_PARAMS.has(name.toLowerCase()) || SENSITIVE_KEY_RE.test(name)

/** Replaces the sensitive values of a `URLSearchParams`; true when one was replaced. */
const filterSearchParams = (params: URLSearchParams): boolean => {
    let filtered = false
    for (const name of new Set(params.keys())) {
        if (isSensitiveQueryParam(name)) {
            params.set(name, '[Filtered]')
            filtered = true
        }
    }
    return filtered
}

/** A raw query string without the leading `?` (the span attribute `url.query`). */
const maskQueryString = (value: string): string => {
    const params = new URLSearchParams(value)
    return filterSearchParams(params) ? params.toString() : value
}

const maskUrl = (value: string): string => {
    try {
        const base = typeof window !== 'undefined' ? window.location.origin : 'http://localhost'
        const url = new URL(value, base)
        return filterSearchParams(url.searchParams) ? url.toString() : value
    } catch {
        return value
    }
}

const ABSOLUTE_URL_RE = /https?:\/\/[^\s"'<>]+/g
const RELATIVE_URL_RE = /^\/\S*$/

/**
 * Masks the URLs of a free text and leaves the rest as it is: `maskUrl` on a whole sentence
 * turns it into a URL (`WebSocket connected` became `https://host/WebSocket%20connected`).
 */
const maskUrlsInText = (text: string): string =>
    RELATIVE_URL_RE.test(text) ? maskUrl(text) : text.replace(ABSOLUTE_URL_RE, maskUrl)

const sanitizeHeaders = (headers: unknown): unknown => {
    if (!headers || typeof headers !== 'object' || Array.isArray(headers)) {
        return headers
    }

    const result: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(headers)) {
        if (/^(authorization|cookie)$/i.test(key)) {
            result[key] = '[Filtered]'
            continue
        }

        if (typeof value === 'string' && URL_KEY_RE.test(key)) {
            result[key] = maskUrl(value)
            continue
        }

        result[key] = value
    }

    return result
}

/**
 * Walks a value that goes to Sentry and takes out what must not leave the browser. A key that
 * looks sensitive (password, token, cookie, authorization…) is dropped from request data
 * (`drop`) and kept with the value `[Filtered]` in breadcrumb data (`filter`), where the
 * breadcrumb is more useful knowing the key was there; headers and URL-like strings are
 * masked the same way in both, and a URL inside any other string (`extra.targetRoute`) too.
 */
const sanitizeTree = (value: unknown, sensitive: 'drop' | 'filter'): unknown => {
    if (typeof value === 'string') {
        return maskUrlsInText(value)
    }

    if (typeof value !== 'object' || value === null) {
        return value
    }

    if (Array.isArray(value)) {
        return value.map((item) => sanitizeTree(item, sensitive))
    }

    const result: Record<string, unknown> = {}
    for (const [key, child] of Object.entries(value)) {
        if (SENSITIVE_KEY_RE.test(key)) {
            if (sensitive === 'filter') {
                result[key] = '[Filtered]'
            }
            continue
        }

        if (key === 'headers') {
            result[key] = sanitizeHeaders(child)
            continue
        }

        if (typeof child === 'string' && URL_KEY_RE.test(key)) {
            result[key] = maskUrl(child)
            continue
        }

        result[key] = sanitizeTree(child, sensitive)
    }

    return result
}

const sanitizeUser = (value: unknown): Record<string, string> | undefined => {
    if (!value || typeof value !== 'object') {
        return undefined
    }

    const user = value as Record<string, unknown>
    if (typeof user.id !== 'string' && typeof user.id !== 'number') {
        return undefined
    }

    return { id: String(user.id) }
}

const applyContext = (scope: SentryScopeLike, ctx?: SentryContext) => {
    scope.setTag('route', ctx?.route || getRoutePath())
    scope.setTag('routeName', getRouteName())
    scope.setTag('locale', getLocale())

    if (ctx?.tags) {
        for (const [key, value] of Object.entries(ctx.tags)) {
            scope.setTag(key, value)
        }
    }

    if (ctx?.extra) {
        for (const [key, value] of Object.entries(ctx.extra)) {
            scope.setExtra(key, value)
        }
    }
}

const replayEnabled = (): boolean =>
    sentryConfig.replaysSessionSampleRate > 0 || sentryConfig.replaysOnErrorSampleRate > 0

const buildInitOptions = (sdk: SentrySdk, replayModule: SentryReplay | null) => {
    const integrations: unknown[] = []

    integrations.push(
        sdk.browserTracingIntegration(boundRouter === null ? {} : { router: boundRouter }),
    )

    if (replayModule !== null) {
        const replay = replayModule.replayIntegration({
            maskAllText: true,
            maskAllInputs: true,
            // The hooks that mask events, breadcrumbs and spans do not run for a
            // replay; its own events (navigation and network breadcrumbs, spans) pass here.
            beforeAddRecordingEvent: maskReplayRecordingEvent,
        })
        integrations.push(replay)
    }

    return integrations
}

/**
 * A custom recording event of Session Replay
 * (a breadcrumb or a span the integration adds) with every URL in it masked. The events of
 * the DOM recorder itself, the page address among them, never pass through this hook: the
 * address is clean because the one-time token is taken out of it before Sentry starts
 * (one-time-url-token.ts). This is the second line.
 */
const maskReplayRecordingEvent = <T extends { data?: unknown }>(event: T): T => ({
    ...event,
    data: sanitizeTree(event.data, 'filter'),
})

/**
 * The envelope header of a replay segment lists the URLs the user visited (`urls`) and the
 * current one (`request.url`); `beforeSend` is not called for it, an event processor is.
 */
const maskReplayEvent = (event: SentryEventLike): SentryEventLike => {
    if (event.type !== 'replay_event') return event
    const masked: SentryEventLike = { ...event }
    if (Array.isArray(event.urls)) {
        masked.urls = event.urls.map((url: unknown) =>
            typeof url === 'string' ? maskUrl(url) : url,
        )
    }
    if (event.request && typeof event.request.url === 'string') {
        masked.request = { ...event.request, url: maskUrl(event.request.url) }
    }
    return masked
}

const beforeSend = (event: SentryEventLike) => {
    const sanitizedEvent: SentryEventLike = {
        ...event,
    }

    if (sanitizedEvent.user) {
        sanitizedEvent.user = sanitizeUser(sanitizedEvent.user) ?? undefined
    }

    if (sanitizedEvent.request) {
        sanitizedEvent.request = {
            ...sanitizedEvent.request,
            headers: sanitizeHeaders(sanitizedEvent.request.headers),
            data: sanitizeTree(sanitizedEvent.request.data, 'drop'),
            url:
                typeof sanitizedEvent.request.url === 'string'
                    ? maskUrl(sanitizedEvent.request.url)
                    : sanitizedEvent.request.url,
        }
    }

    if (sanitizedEvent.extra) {
        sanitizedEvent.extra = sanitizeTree(sanitizedEvent.extra, 'filter')
    }

    if (Array.isArray(sanitizedEvent.breadcrumbs)) {
        sanitizedEvent.breadcrumbs = sanitizedEvent.breadcrumbs.map(
            (breadcrumb: Record<string, unknown> | null) => {
                if (!breadcrumb) return breadcrumb
                return beforeBreadcrumb({ ...breadcrumb })
            },
        )
    }

    return sanitizedEvent
}

const beforeBreadcrumb = (breadcrumb: SentryBreadcrumbLike | null) => {
    if (!breadcrumb) {
        return breadcrumb
    }

    const sanitized: SentryBreadcrumbLike = {
        ...breadcrumb,
    }

    if (sanitized.data) {
        sanitized.data = sanitizeTree(sanitized.data, 'filter')
    }

    if (typeof sanitized.message === 'string') {
        sanitized.message = maskUrlsInText(sanitized.message)
    }

    if (sanitized.category === 'navigation' && sanitized.data) {
        sanitized.data = sanitizeTree(sanitized.data, 'filter')
    }

    return sanitized
}

const QUERY_PARAM_ATTRIBUTE_RE = /^query\.(.+)$/
const QUERY_STRING_ATTRIBUTE_RE = /^(url|http)\.query$/

const maskSpanString = (key: string, value: string): string => {
    const param = QUERY_PARAM_ATTRIBUTE_RE.exec(key)?.[1]
    if ((param !== undefined && isSensitiveQueryParam(param)) || SENSITIVE_KEY_RE.test(key)) {
        return '[Filtered]'
    }

    return QUERY_STRING_ATTRIBUTE_RE.test(key) ? maskQueryString(value) : maskUrlsInText(value)
}

const sanitizeSpanAttribute = (key: string, value: unknown): unknown => {
    if (typeof value === 'string') {
        return maskSpanString(key, value)
    }

    if (Array.isArray(value)) {
        return value.map((item) => (typeof item === 'string' ? maskSpanString(key, item) : item))
    }

    // A typed attribute `{ value, type }`.
    if (
        value &&
        typeof value === 'object' &&
        typeof (value as { value?: unknown }).value === 'string'
    ) {
        const typed = value as { value: string }
        return { ...typed, value: maskSpanString(key, typed.value) }
    }

    return value
}

/**
 * `beforeSend` does not see tracing: spans leave through `beforeSendSpan` (Sentry 11 streams
 * them by default, so `beforeSendTransaction` is not called). The Vue router integration copies
 * every query parameter into a `query.<name>` attribute and the URL into `url.full`, so an open
 * `/reset-password?token=…` would send the token; both are masked here.
 */
const beforeSendSpan = (span: SentrySpanLike): SentrySpanLike => {
    const sanitized: SentrySpanLike = { ...span }

    if (typeof sanitized.name === 'string') {
        sanitized.name = maskUrlsInText(sanitized.name)
    }

    if (sanitized.attributes && typeof sanitized.attributes === 'object') {
        sanitized.attributes = Object.fromEntries(
            Object.entries(sanitized.attributes).map(([key, value]) => [
                key,
                sanitizeSpanAttribute(key, value),
            ]),
        )
    }

    return sanitized
}

/** The work of `sentryService.init`, once at a time. */
async function startSentry(app: App, router: Router): Promise<void> {
    if (!sentryConfig.enabled || !enabled) {
        enabled = false
        pending.length = 0
        return
    }

    if (initialized) {
        return
    }

    window.addEventListener('error', onEarlyError)
    window.addEventListener('unhandledrejection', onEarlyRejection)
    try {
        // The Replay chunk comes only with Replay on, loaded next to the SDK; the
        // integration still goes to init, so a replay starts with the page as before.
        const [sdk, replayModule] = await Promise.all([
            import('./sentry-sdk'),
            replayEnabled() ? import('./sentry-replay') : Promise.resolve(null),
        ])
        boundRouter = router
        const integrations = buildInitOptions(sdk, replayModule)

        sdk.init({
            app,
            dsn: sentryConfig.dsn,
            environment: sentryConfig.environment,
            release: sentryConfig.release,
            tracesSampleRate: sentryConfig.tracesSampleRate,
            replaysSessionSampleRate: sentryConfig.replaysSessionSampleRate,
            replaysOnErrorSampleRate: sentryConfig.replaysOnErrorSampleRate,
            maxBreadcrumbs: 50,
            // Sentry 11 removed `sendDefaultPii` and collects user info, cookies and
            // bodies by default; keep the previous `sendDefaultPii: false` behaviour.
            dataCollection: {
                userInfo: false,
                cookies: false,
                httpBodies: [],
                genAI: { inputs: false, outputs: false },
                stackFrameVariables: false,
            },
            integrations: (defaultIntegrations: unknown[] = []) =>
                [...defaultIntegrations, ...integrations] as never,
            beforeSend: beforeSend as never,
            beforeBreadcrumb: beforeBreadcrumb as never,
            beforeSendSpan: beforeSendSpan as never,
        })
        // The only hook a replay event passes through.
        sdk.addEventProcessor(maskReplayEvent as never)

        Sentry = sdk
        initialized = true
        enabled = true
    } catch (error) {
        Sentry = null
        enabled = false
        initialized = false
        boundRouter = null
        console.warn('[Sentry] Frontend initialization failed:', error)
    } finally {
        window.removeEventListener('error', onEarlyError)
        window.removeEventListener('unhandledrejection', onEarlyRejection)
    }

    const waiting = pending.splice(0)
    if (!initialized) return
    for (const call of waiting) {
        if (call.kind === 'exception') sentryService.captureException(call.err, call.ctx)
        else if (call.kind === 'message')
            sentryService.captureMessage(call.message, call.level, call.ctx)
        else sentryService.setUser(call.user)
    }
}

export const sentryService = {
    /**
     * Loads the SDK and starts it. The app awaits this before `app.mount` when Sentry is on, so
     * an error of the first mount and the `pageload` of the first route reach the SDK. With
     * Sentry off it returns at once and loads nothing. A failure to load turns Sentry off and
     * never blocks the app.
     */
    init(app: App, router: Router): Promise<void> {
        // single-flight. A second call while the first loads the SDK gets the same
        // promise instead of starting another load and another Sentry.init.
        initInFlight ??= startSentry(app, router).finally(() => {
            initInFlight = null
        })
        return initInFlight
    },

    isEnabled(): boolean {
        return enabled && initialized
    },

    captureException(err: unknown, ctx?: SentryContext): void {
        if (isLoading()) {
            keep({ kind: 'exception', err, ...(ctx !== undefined && { ctx }) })
            return
        }
        if (!this.isEnabled() || Sentry === null) {
            return
        }

        const sdk = Sentry
        sdk.withScope((scope: SentryScopeLike) => {
            applyContext(scope, ctx)
            sdk.captureException(err)
        })
    },

    captureMessage(message: string, level: SentryLevel = 'info', ctx?: SentryContext): void {
        if (isLoading()) {
            keep({ kind: 'message', message, level, ...(ctx !== undefined && { ctx }) })
            return
        }
        if (!this.isEnabled() || Sentry === null) {
            return
        }

        const sdk = Sentry
        sdk.withScope((scope: SentryScopeLike) => {
            applyContext(scope, ctx)
            sdk.captureMessage(message, level)
        })
    },

    setUser(user: { id: string } | null): void {
        if (isLoading()) {
            keep({ kind: 'user', user })
            return
        }
        if (!this.isEnabled() || Sentry === null) {
            return
        }

        Sentry.setUser(user ? { id: user.id } : null)
    },

    withScope<T>(ctx: SentryContext, fn: () => T): T {
        if (!this.isEnabled() || Sentry === null) {
            return fn()
        }

        return Sentry.withScope((scope: SentryScopeLike) => {
            applyContext(scope, ctx)
            return fn()
        })
    },

    flush(timeoutMs = 2000): Promise<boolean> {
        if (!this.isEnabled() || Sentry === null) {
            return Promise.resolve(true)
        }

        return Sentry.flush(timeoutMs)
    },
}

/**
 * The `error-reporters` slot of utils/error-reporter.ts. Its start also arms the error of the
 * first mount of the e2e Sentry build (compiled out of every other build: a static env check).
 */
export const sentryErrorReporter: ErrorReporter = {
    init(app, router) {
        if (import.meta.env.VITE_E2E_SENTRY_MOUNT_ERROR === 'true') installE2eMountError(app)
        return sentryService.init(app, router)
    },
    captureException: (err, ctx) => {
        sentryService.captureException(err, ctx)
    },
    captureMessage: (message, level, ctx) => {
        sentryService.captureMessage(message, level, ctx)
    },
    setUser: (user) => {
        sentryService.setUser(user)
    },
}
