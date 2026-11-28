import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import type { App } from 'vue'
import type { Router } from 'vue-router'

const sentryMocks = vi.hoisted(() => {
    interface ScopeMock {
        setTag: ReturnType<typeof vi.fn>
        setExtra: ReturnType<typeof vi.fn>
        setUser: ReturnType<typeof vi.fn>
    }

    const scope = {
        setTag: vi.fn(),
        setExtra: vi.fn(),
        setUser: vi.fn(),
    } satisfies ScopeMock

    return {
        scope,
        init: vi.fn(),
        captureException: vi.fn(),
        captureMessage: vi.fn(),
        setUser: vi.fn(),
        flush: vi.fn().mockResolvedValue(true),
        withScope: vi.fn((callback: (scope: ScopeMock) => unknown) => callback(scope)),
        browserTracingIntegration: vi.fn(() => ({ name: 'browserTracingIntegration' })),
        replayIntegration: vi.fn((...args: unknown[]) => ({ name: 'replayIntegration', args })),
        addEventProcessor: vi.fn((...args: unknown[]) => args.length),
    }
})

vi.mock('@sentry/vue', () => sentryMocks)

const loadService = async () => {
    const serviceModule = await import('@/utils/sentry-service')
    return serviceModule.sentryService
}

const loadConfig = async () => {
    const configModule = await import('@/utils/sentry-config')
    return configModule.sentryConfig
}

const createRouterMock = (path = '/account', name: string | symbol | null = 'UserAccount') =>
    ({
        currentRoute: ref({
            path,
            fullPath: path,
            name,
        }),
    }) as unknown as Router

const createAppMock = () => ({}) as App

describe('sentry config', () => {
    beforeEach(() => {
        vi.resetModules()
        vi.clearAllMocks()
        vi.unstubAllEnvs()
    })

    afterEach(() => {
        vi.unstubAllEnvs()
    })

    it('falls back to 0 for invalid trace sample rate and warns once', async () => {
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
        vi.stubEnv('VITE_SENTRY_DSN', 'https://example.invalid/1')
        vi.stubEnv('VITE_SENTRY_ENABLED', 'true')
        vi.stubEnv('VITE_SENTRY_TRACES_SAMPLE_RATE', 'not-a-number')

        const config = await loadConfig()

        expect(config.tracesSampleRate).toBe(0)
        expect(warnSpy).toHaveBeenCalledTimes(1)

        warnSpy.mockRestore()
    })
})

describe('sentry service', () => {
    beforeEach(() => {
        vi.resetModules()
        vi.clearAllMocks()
        vi.unstubAllEnvs()
    })

    afterEach(() => {
        vi.unstubAllEnvs()
    })

    it('is a no-op when DSN is unset', async () => {
        vi.stubEnv('VITE_SENTRY_DSN', '')
        vi.stubEnv('VITE_SENTRY_ENABLED', 'true')

        const sentryService = await loadService()
        await sentryService.init(createAppMock(), createRouterMock())

        expect(sentryService.isEnabled()).toBe(false)
        await expect(sentryService.flush(2000)).resolves.toBe(true)

        sentryService.captureException(new Error('boom'))
        sentryService.captureMessage('boom')
        sentryService.setUser({ id: '123' })

        expect(sentryMocks.init).not.toHaveBeenCalled()
        expect(sentryMocks.captureException).not.toHaveBeenCalled()
        expect(sentryMocks.captureMessage).not.toHaveBeenCalled()
        expect(sentryMocks.setUser).not.toHaveBeenCalled()
    })

    it('is a no-op when the kill switch is false', async () => {
        vi.stubEnv('VITE_SENTRY_DSN', 'https://example.invalid/2')
        vi.stubEnv('VITE_SENTRY_ENABLED', 'false')

        const sentryService = await loadService()
        await sentryService.init(createAppMock(), createRouterMock())

        expect(sentryService.isEnabled()).toBe(false)
        expect(sentryMocks.init).not.toHaveBeenCalled()
    })

    it('attaches route, routeName, locale, tags, and extra when capturing exceptions', async () => {
        vi.stubEnv('VITE_SENTRY_DSN', 'https://example.invalid/3')
        vi.stubEnv('VITE_SENTRY_ENABLED', 'true')

        const { i18n } = await import('@/plugins/i18n')
        i18n.global.locale.value = 'uk'

        const sentryService = await loadService()
        await sentryService.init(createAppMock(), createRouterMock('/account', 'UserAccount'))
        sentryService.captureException(new Error('boom'), {
            tags: { intent: 'submit-form' },
            extra: { foo: 'bar' },
        })

        expect(sentryMocks.captureException).toHaveBeenCalledTimes(1)
        expect(sentryMocks.scope.setTag).toHaveBeenCalledWith('route', '/account')
        expect(sentryMocks.scope.setTag).toHaveBeenCalledWith('routeName', 'UserAccount')
        expect(sentryMocks.scope.setTag).toHaveBeenCalledWith('locale', 'uk')
        expect(sentryMocks.scope.setTag).toHaveBeenCalledWith('intent', 'submit-form')
        expect(sentryMocks.scope.setExtra).toHaveBeenCalledWith('foo', 'bar')
    })

    it('disables personal and payload data collection (Sentry 11 defaults collect it)', async () => {
        vi.stubEnv('VITE_SENTRY_DSN', 'https://example.invalid/4')
        vi.stubEnv('VITE_SENTRY_ENABLED', 'true')

        const sentryService = await loadService()
        await sentryService.init(createAppMock(), createRouterMock())

        expect(sentryMocks.init).toHaveBeenCalledWith(
            expect.objectContaining({
                dataCollection: expect.objectContaining({
                    userInfo: false,
                    cookies: false,
                    httpBodies: [],
                }),
            }),
        )
    })

    it('sanitizes events and breadcrumbs before send', async () => {
        vi.stubEnv('VITE_SENTRY_DSN', 'https://example.invalid/4')
        vi.stubEnv('VITE_SENTRY_ENABLED', 'true')

        const sentryService = await loadService()
        await sentryService.init(createAppMock(), createRouterMock())

        const initOptions = sentryMocks.init.mock.calls[0]?.[0]
        expect(initOptions).toBeDefined()

        const beforeSend = initOptions.beforeSend as (
            event: Record<string, unknown>,
        ) => Record<string, unknown>
        const beforeBreadcrumb = initOptions.beforeBreadcrumb as (
            breadcrumb: Record<string, unknown> | null,
        ) => Record<string, unknown> | null

        const event = beforeSend({
            user: {
                id: 42,
                email: 'user@example.com',
                username: 'demo',
            },
            request: {
                url: 'https://example.com/api?token=secret&state=abc',
                headers: {
                    Authorization: 'Bearer abc',
                    Cookie: 'session=abc',
                    Accept: 'application/json',
                },
                data: {
                    password: 'hunter2',
                    token: 'secret',
                    nested: {
                        api_key: 'should-drop',
                        safe: 'keep',
                    },
                },
            },
        })

        expect(event.user).toEqual({ id: '42' })
        expect((event.request as Record<string, unknown>).url).toContain('%5BFiltered%5D')
        expect((event.request as Record<string, unknown>).headers).toEqual({
            Authorization: '[Filtered]',
            Cookie: '[Filtered]',
            Accept: 'application/json',
        })
        expect((event.request as Record<string, unknown>).data).toEqual({
            nested: {
                safe: 'keep',
            },
        })

        const breadcrumb = beforeBreadcrumb({
            category: 'navigation',
            data: {
                url: 'https://example.com/path?token=secret&code=123',
                from: 'https://example.com/from?state=1',
                headers: {
                    Authorization: 'Bearer abc',
                    Cookie: 'sid=abc',
                },
            },
        })

        expect((breadcrumb?.data as Record<string, unknown>).url).toContain('%5BFiltered%5D')
        expect((breadcrumb?.data as Record<string, unknown>).from).toContain('%5BFiltered%5D')
        expect((breadcrumb?.data as Record<string, unknown>).headers).toEqual({
            Authorization: '[Filtered]',
            Cookie: '[Filtered]',
        })
    })

    // feat-162 (review 2026-11-10): the message of every breadcrumb went through the URL
    // mask, which parses its input as a URL: a plain sentence came out as a link.
    it('masks the URLs of a breadcrumb message and leaves plain text alone', async () => {
        vi.stubEnv('VITE_SENTRY_DSN', 'https://example.invalid/4')
        vi.stubEnv('VITE_SENTRY_ENABLED', 'true')

        const sentryService = await loadService()
        await sentryService.init(createAppMock(), createRouterMock())

        const initOptions = sentryMocks.init.mock.calls[0]?.[0]
        const beforeBreadcrumb = initOptions.beforeBreadcrumb as (
            breadcrumb: Record<string, unknown> | null,
        ) => Record<string, unknown> | null
        const messageOf = (message: string): unknown =>
            beforeBreadcrumb({ category: 'console', message })?.message

        expect(messageOf('WebSocket connected')).toBe('WebSocket connected')
        expect(messageOf('Sign-in failed: wrong password?')).toBe('Sign-in failed: wrong password?')
        expect(messageOf('GET https://example.com/reset?token=secret failed')).toBe(
            'GET https://example.com/reset?token=%5BFiltered%5D failed',
        )
        expect(messageOf('/reset-password?token=secret')).toContain('token=%5BFiltered%5D')
        expect(messageOf('/reset-password?token=secret')).not.toContain('secret')
    })

    // feat-075 (I): request data and breadcrumb data share one walker; they differ only in what
    // happens to a sensitive key (dropped from the request, kept as "[Filtered]" in a breadcrumb).
    it('treats a sensitive key by where it is: dropped in request data, filtered in breadcrumbs', async () => {
        vi.stubEnv('VITE_SENTRY_DSN', 'https://example.invalid/4')
        vi.stubEnv('VITE_SENTRY_ENABLED', 'true')

        const sentryService = await loadService()
        await sentryService.init(createAppMock(), createRouterMock())

        const initOptions = sentryMocks.init.mock.calls[0]?.[0]
        const beforeSend = initOptions.beforeSend as (
            event: Record<string, unknown>,
        ) => Record<string, unknown>
        const beforeBreadcrumb = initOptions.beforeBreadcrumb as (
            breadcrumb: Record<string, unknown> | null,
        ) => Record<string, unknown> | null

        const data = {
            list: [{ password: 'p', ok: 1 }, 'text', null, 7],
            nested: {
                api_key: 'k',
                refreshToken: 't',
                safe: 'keep',
                href: 'https://x.test/?code=1',
            },
        }

        const breadcrumb = beforeBreadcrumb({ category: 'x', data })
        expect(breadcrumb?.data).toEqual({
            list: [{ password: '[Filtered]', ok: 1 }, 'text', null, 7],
            nested: {
                api_key: '[Filtered]',
                refreshToken: '[Filtered]',
                safe: 'keep',
                href: expect.stringContaining('%5BFiltered%5D'),
            },
        })

        const event = beforeSend({ request: { data } })
        expect((event.request as Record<string, unknown>).data).toEqual({
            list: [{ ok: 1 }, 'text', null, 7],
            nested: { safe: 'keep', href: expect.stringContaining('%5BFiltered%5D') },
        })

        // A breadcrumb that reaches the event unfiltered is cleaned once more at send.
        const sent = beforeSend({ breadcrumbs: [{ category: 'x', data: { token: 't', safe: 1 } }] })
        expect((sent.breadcrumbs as { data: unknown }[])[0]?.data).toEqual({
            token: '[Filtered]',
            safe: 1,
        })
    })

    // Security review of main at 68789d6 (MEDIUM): beforeSend cleaned request and breadcrumbs
    // but sent `extra` as is, so `extra.targetRoute` carried `?token=…` of a failed navigation.
    it('masks URLs and sensitive keys in event extra', async () => {
        vi.stubEnv('VITE_SENTRY_DSN', 'https://example.invalid/4')
        vi.stubEnv('VITE_SENTRY_ENABLED', 'true')

        const sentryService = await loadService()
        await sentryService.init(createAppMock(), createRouterMock())

        const beforeSend = sentryMocks.init.mock.calls[0]?.[0].beforeSend as (
            event: Record<string, unknown>,
        ) => Record<string, unknown>

        const event = beforeSend({
            extra: {
                targetRoute: '/reset-password?token=secret&lang=uk',
                nested: { note: 'see https://x.test/cb?code=abc', resetToken: 'raw' },
                plain: '/account',
                count: 3,
            },
        })

        expect(event.extra).toEqual({
            targetRoute: expect.stringContaining('token=%5BFiltered%5D'),
            nested: {
                note: 'see https://x.test/cb?code=%5BFiltered%5D',
                resetToken: '[Filtered]',
            },
            plain: '/account',
            count: 3,
        })
        expect(JSON.stringify(event)).not.toContain('secret')
        expect(JSON.stringify(event)).toContain('lang=uk')
    })

    // Security review of main at 68789d6 (HIGH): the Vue router integration copies query
    // parameters into span attributes; beforeSend does not run on spans.
    it('masks query tokens and URLs in span attributes before send', async () => {
        vi.stubEnv('VITE_SENTRY_DSN', 'https://example.invalid/4')
        vi.stubEnv('VITE_SENTRY_ENABLED', 'true')

        const sentryService = await loadService()
        await sentryService.init(createAppMock(), createRouterMock())

        const beforeSendSpan = sentryMocks.init.mock.calls[0]?.[0].beforeSendSpan as (
            span: Record<string, unknown>,
        ) => Record<string, unknown>
        expect(beforeSendSpan).toBeTypeOf('function')

        const span = beforeSendSpan({
            name: '/reset-password',
            attributes: {
                'query.token': 'secret',
                'query.state': 'xyz',
                'query.lang': 'uk',
                'url.full': 'https://app.test/reset-password?token=secret&lang=uk',
                'url.query': 'token=secret&lang=uk',
                'http.request.header.authorization': 'Bearer abc',
                'sentry.op': 'navigation',
                typed: { value: 'https://app.test/?access_token=secret', type: 'string' },
                count: 2,
            },
        })

        expect(span.name).toBe('/reset-password')
        expect(span.attributes).toEqual({
            'query.token': '[Filtered]',
            'query.state': '[Filtered]',
            'query.lang': 'uk',
            'url.full': 'https://app.test/reset-password?token=%5BFiltered%5D&lang=uk',
            'url.query': 'token=%5BFiltered%5D&lang=uk',
            'http.request.header.authorization': '[Filtered]',
            'sentry.op': 'navigation',
            typed: { value: 'https://app.test/?access_token=%5BFiltered%5D', type: 'string' },
            count: 2,
        })
    })

    it('forwards only the user id when setting user context', async () => {
        vi.stubEnv('VITE_SENTRY_DSN', 'https://example.invalid/5')
        vi.stubEnv('VITE_SENTRY_ENABLED', 'true')

        const sentryService = await loadService()
        await sentryService.init(createAppMock(), createRouterMock())
        sentryService.setUser({ id: '123' })

        expect(sentryMocks.setUser).toHaveBeenCalledWith({ id: '123' })
    })

    // feat-205 (security review 2026-11-12, L-17): beforeSend, beforeBreadcrumb and
    // beforeSendSpan are not called for a replay.
    describe('Session Replay', () => {
        const initWithReplay = async () => {
            vi.stubEnv('VITE_SENTRY_DSN', 'https://example.invalid/7')
            vi.stubEnv('VITE_SENTRY_ENABLED', 'true')
            vi.stubEnv('VITE_SENTRY_REPLAYS_SESSION_SAMPLE_RATE', '1')
            const sentryService = await loadService()
            await sentryService.init(createAppMock(), createRouterMock())
        }

        it('masks the URLs of the recording events the integration adds', async () => {
            await initWithReplay()
            const options = sentryMocks.replayIntegration.mock.calls[0]?.[0] as {
                beforeAddRecordingEvent: (event: unknown) => unknown
            }

            const masked = options.beforeAddRecordingEvent({
                type: 5,
                timestamp: 1,
                data: {
                    tag: 'performanceSpan',
                    payload: {
                        op: 'navigation.push',
                        description: 'https://app.example.com/reset-password?token=canary&lang=uk',
                        data: { previous: '/login', url: '/verify-email?token=canary' },
                    },
                },
            })

            const text = JSON.stringify(masked)
            expect(text).not.toContain('canary')
            expect(text).toContain('lang=uk')
            expect(masked).toMatchObject({
                type: 5,
                timestamp: 1,
                data: { tag: 'performanceSpan', payload: { op: 'navigation.push' } },
            })
        })

        it('masks the URLs in the header of a replay segment and leaves other events alone', async () => {
            await initWithReplay()
            const processor = sentryMocks.addEventProcessor.mock.calls[0]?.[0] as (
                event: Record<string, unknown>,
            ) => Record<string, unknown>
            expect(processor).toBeTypeOf('function')

            const replay = processor({
                type: 'replay_event',
                replay_id: 'r1',
                urls: ['https://app.example.com/reset-password?token=canary', '/account'],
                request: { url: 'https://app.example.com/verify-email?token=canary&x=1' },
            })
            expect(JSON.stringify(replay)).not.toContain('canary')
            expect(replay).toMatchObject({ type: 'replay_event', replay_id: 'r1' })
            expect((replay.urls as string[])[1]).toBe('/account')

            const error = { message: 'x', request: { url: '/reset-password?token=canary' } }
            expect(processor(error)).toBe(error)
        })
    })

    it('emits replay integration only when replay sample rates are enabled', async () => {
        vi.stubEnv('VITE_SENTRY_DSN', 'https://example.invalid/6')
        vi.stubEnv('VITE_SENTRY_ENABLED', 'true')
        vi.stubEnv('VITE_SENTRY_REPLAYS_SESSION_SAMPLE_RATE', '0.1')
        vi.stubEnv('VITE_SENTRY_REPLAYS_ON_ERROR_SAMPLE_RATE', '0')

        const sentryService = await loadService()
        await sentryService.init(createAppMock(), createRouterMock())

        expect(sentryMocks.replayIntegration).toHaveBeenCalledTimes(1)
    })
})
