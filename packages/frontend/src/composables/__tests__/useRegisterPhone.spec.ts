import { mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { defineComponent } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import en from '../../locales/en'
import { useRegisterPhone } from '../useRegisterPhone'

// feat-352 (Р2): confirm → complete with partial success, one test per row of the plan's table.

const NOW = Date.parse('2026-12-06T10:00:00.000Z')
const PHONE = '+380 67 123 45 67'
const STORED_PHONE = '+380671234567'
const FORM = { phone: PHONE, name: 'Jane', password: 'secret-password-1' }
const USER = { id: '7', name: 'Jane', email: '', phone: STORED_PHONE }

interface Answer {
    data: unknown
    error: unknown
}
const ok = (data: unknown): Answer => ({ data, error: null })
const failed = (transportCode: number, data: unknown = null, message = 'failed'): Answer => ({
    data,
    error: { transportCode, message },
})
const started = (challengeId = 'challenge-1') =>
    ok({
        status: 'success',
        challengeId,
        expiresAt: new Date(NOW + 10 * 60_000).toISOString(),
        resendAvailableAt: new Date(NOW + 60_000).toISOString(),
    })
const confirmedAnswer = ok({ status: 'success' })
const signedUp = ok({ status: 'success', user: USER })
const sessionOf = (user: object | null): Answer =>
    user === null
        ? failed(401, { status: 'error', code: 'unauthorized', message: 'Unauthorized' })
        : ok({ status: 'ok', user })

const deferred = () => {
    let resolve: (value: Answer) => void = () => undefined
    const promise = new Promise<Answer>((r) => {
        resolve = r
    })
    return { promise, resolve }
}

function setup() {
    let now = NOW
    const deps = {
        start: vi.fn(),
        confirm: vi.fn(),
        complete: vi.fn(),
        session: vi.fn(),
        now: () => now,
        onSignedIn: vi.fn(),
        onAccountExists: vi.fn(),
    }
    let api!: ReturnType<typeof useRegisterPhone>
    mount(
        defineComponent({
            setup() {
                api = useRegisterPhone(deps)
                return () => null
            },
        }),
        { global: { plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })] } },
    )
    return {
        deps,
        api,
        advance: (ms: number) => {
            now += ms
        },
    }
}

/** Form submitted and the code confirmed; `complete` answers what the test says. */
async function toComplete(complete: Answer) {
    const ctx = setup()
    ctx.deps.start.mockResolvedValue(started())
    ctx.deps.confirm.mockResolvedValue(confirmedAnswer)
    ctx.deps.complete.mockResolvedValueOnce(complete)
    await ctx.api.submit(FORM)
    await ctx.api.confirmCode('123456')
    return ctx
}

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('useRegisterPhone', () => {
    it('sends the code to the typed number and asks for it', async () => {
        const { deps, api } = setup()
        deps.start.mockResolvedValue(started())
        await api.submit(FORM)
        expect(deps.start).toHaveBeenCalledWith({ phone: PHONE })
        expect(api.step.value).toBe('code')
        expect(api.resendAvailableAt.value).toBe(NOW + 60_000)
    })

    it('a refused start stays on the form with the server message', async () => {
        const { deps, api } = setup()
        deps.start.mockResolvedValue(
            failed(429, { status: 'error', code: 'rate_limited', message: 'Too many codes' }),
        )
        await api.submit(FORM)
        expect(api.step.value).toBe('form')
        expect(api.formError.value).toBe('Too many codes')
    })

    it('confirm succeeds: the account is completed at once and signed in', async () => {
        const { deps } = await toComplete(signedUp)
        expect(deps.complete).toHaveBeenCalledWith({
            challengeId: 'challenge-1',
            name: 'Jane',
            password: 'secret-password-1',
        })
        expect(deps.onSignedIn).toHaveBeenCalledWith(USER)
    })

    it('a wrong code (or 429) stays on the code step with the message', async () => {
        const { deps, api } = setup()
        deps.start.mockResolvedValue(started())
        deps.confirm.mockResolvedValue(
            failed(400, { status: 'error', code: 'bad_request', message: 'Invalid code' }),
        )
        await api.submit(FORM)
        await api.confirmCode('000000')
        expect(api.step.value).toBe('code')
        expect(api.codeError.value).toBe('Invalid code')
        expect(deps.complete).not.toHaveBeenCalled()
    })

    it('a lost answer to the code: a new code only after the resend time', async () => {
        const { deps, api, advance } = setup()
        deps.start.mockResolvedValue(started())
        deps.confirm.mockResolvedValue(failed(0))
        await api.submit(FORM)
        await api.confirmCode('123456')
        expect(api.step.value).toBe('code-unverified')

        await api.resendCode()
        expect(deps.start).toHaveBeenCalledTimes(1)

        advance(60_000)
        deps.start.mockResolvedValue(started('challenge-2'))
        await api.resendCode()
        expect(deps.start).toHaveBeenCalledTimes(2)
        expect(api.step.value).toBe('code')
    })

    it('422 on complete: field errors; fixing them calls only complete', async () => {
        const { deps, api } = await toComplete(
            failed(422, {
                status: 'error',
                code: 'validation_failed',
                message: 'Validation failed',
                details: {
                    kind: 'validation',
                    messages: ['password too weak'],
                    issues: [{ path: 'password', message: 'password too weak' }],
                },
            }),
        )
        expect(api.step.value).toBe('form')
        expect(api.fieldErrors.value).toEqual({ password: 'password too weak' })

        deps.complete.mockResolvedValueOnce(signedUp)
        await api.submit({ ...FORM, password: 'a-better-password-2' })

        expect(deps.start).toHaveBeenCalledTimes(1)
        expect(deps.confirm).toHaveBeenCalledTimes(1)
        expect(deps.complete).toHaveBeenLastCalledWith({
            challengeId: 'challenge-1',
            name: 'Jane',
            password: 'a-better-password-2',
        })
        expect(deps.onSignedIn).toHaveBeenCalledWith(USER)
    })

    it('a changed number after the code: a new code for it, never complete with the old one', async () => {
        const { deps, api } = await toComplete(failed(422, { status: 'error', details: {} }))
        deps.start.mockResolvedValue(started('challenge-2'))
        await api.submit({ ...FORM, phone: '+380671234500' })

        expect(deps.start).toHaveBeenLastCalledWith({ phone: '+380671234500' })
        expect(deps.complete).toHaveBeenCalledTimes(1)
        expect(api.step.value).toBe('code')
    })

    it('409, then the session check: anonymous → sign-in with the number', async () => {
        const ctx = setup()
        ctx.deps.start.mockResolvedValue(started())
        ctx.deps.confirm.mockResolvedValue(confirmedAnswer)
        ctx.deps.complete.mockResolvedValue(failed(409, { status: 'error', message: 'exists' }))
        ctx.deps.session.mockResolvedValue(sessionOf(null))
        await ctx.api.submit(FORM)
        await ctx.api.confirmCode('123456')
        expect(ctx.deps.onAccountExists).toHaveBeenCalledWith(PHONE)
        expect(ctx.deps.onSignedIn).not.toHaveBeenCalled()
    })

    it('409 while the session is already this account: signed in', async () => {
        const ctx = setup()
        ctx.deps.start.mockResolvedValue(started())
        ctx.deps.confirm.mockResolvedValue(confirmedAnswer)
        ctx.deps.complete.mockResolvedValue(failed(409, { status: 'error', message: 'exists' }))
        ctx.deps.session.mockResolvedValue(sessionOf(USER))
        await ctx.api.submit(FORM)
        await ctx.api.confirmCode('123456')
        expect(ctx.deps.onSignedIn).toHaveBeenCalledWith(USER)
        expect(ctx.deps.onAccountExists).not.toHaveBeenCalled()
    })

    it('400 "challenge must be confirmed", anonymous: the confirmation is stale, a new code, no sign-in offer', async () => {
        const ctx = setup()
        ctx.deps.start.mockResolvedValue(started())
        ctx.deps.confirm.mockResolvedValue(confirmedAnswer)
        ctx.deps.complete.mockResolvedValue(
            failed(400, {
                status: 'error',
                message:
                    'Phone registration challenge must be confirmed before completing registration',
            }),
        )
        ctx.deps.session.mockResolvedValue(sessionOf(null))
        await ctx.api.submit(FORM)
        await ctx.api.confirmCode('123456')

        expect(ctx.api.step.value).toBe('form')
        expect(ctx.api.formError.value).toBe(en.auth.phoneConfirmationExpired)
        expect(ctx.deps.onAccountExists).not.toHaveBeenCalled()

        ctx.deps.start.mockResolvedValue(started('challenge-2'))
        await ctx.api.submit(FORM)
        expect(ctx.deps.start).toHaveBeenCalledTimes(2)
    })

    it.each([
        ['a network error', failed(0)],
        ['a 5xx', failed(502)],
    ])('%s on complete: the session decides', async (_label, lost) => {
        // own → signed in
        const own = setup()
        own.deps.start.mockResolvedValue(started())
        own.deps.confirm.mockResolvedValue(confirmedAnswer)
        own.deps.complete.mockResolvedValue(lost)
        own.deps.session.mockResolvedValue(sessionOf(USER))
        await own.api.submit(FORM)
        await own.api.confirmCode('123456')
        expect(own.deps.onSignedIn).toHaveBeenCalledWith(USER)

        // anonymous → retry calls only complete
        const anon = setup()
        anon.deps.start.mockResolvedValue(started())
        anon.deps.confirm.mockResolvedValue(confirmedAnswer)
        anon.deps.complete.mockResolvedValueOnce(lost).mockResolvedValueOnce(signedUp)
        anon.deps.session.mockResolvedValue(sessionOf(null))
        await anon.api.submit(FORM)
        await anon.api.confirmCode('123456')
        expect(anon.api.step.value).toBe('retry-complete')
        await anon.api.retryComplete()
        expect(anon.deps.start).toHaveBeenCalledTimes(1)
        expect(anon.deps.confirm).toHaveBeenCalledTimes(1)
        expect(anon.deps.onSignedIn).toHaveBeenCalledWith(USER)

        // another account in this browser → not a successful registration
        const other = setup()
        other.deps.start.mockResolvedValue(started())
        other.deps.confirm.mockResolvedValue(confirmedAnswer)
        other.deps.complete.mockResolvedValue(lost)
        other.deps.session.mockResolvedValue(sessionOf({ ...USER, id: '9', phone: '+15550001111' }))
        await other.api.submit(FORM)
        await other.api.confirmCode('123456')
        expect(other.api.step.value).toBe('other-account')
        expect(other.deps.onSignedIn).not.toHaveBeenCalled()

        // the check itself fails → unknown; checking again asks only the session
        const unknown = setup()
        unknown.deps.start.mockResolvedValue(started())
        unknown.deps.confirm.mockResolvedValue(confirmedAnswer)
        unknown.deps.complete.mockResolvedValue(lost)
        unknown.deps.session.mockResolvedValueOnce(failed(0)).mockResolvedValueOnce(sessionOf(USER))
        await unknown.api.submit(FORM)
        await unknown.api.confirmCode('123456')
        expect(unknown.api.step.value).toBe('check-session')
        await unknown.api.recheckSession()
        expect(unknown.deps.complete).toHaveBeenCalledTimes(1)
        expect(unknown.deps.onSignedIn).toHaveBeenCalledWith(USER)
    })

    it('after the confirmation expires, a submit starts again with a new code', async () => {
        const ctx = await toComplete(failed(422, { status: 'error', details: {} }))
        ctx.advance(10 * 60_000)
        ctx.deps.start.mockResolvedValue(started('challenge-2'))
        await ctx.api.submit(FORM)
        expect(ctx.deps.start).toHaveBeenCalledTimes(2)
        expect(ctx.deps.complete).toHaveBeenCalledTimes(1)
    })

    it('back during confirm: its answer is dropped and complete never runs', async () => {
        const { deps, api } = setup()
        deps.start.mockResolvedValue(started())
        const pending = deferred()
        deps.confirm.mockReturnValue(pending.promise)
        await api.submit(FORM)
        const confirming = api.confirmCode('123456')

        api.back()
        pending.resolve(confirmedAnswer)
        await confirming

        expect(api.step.value).toBe('form')
        expect(deps.complete).not.toHaveBeenCalled()
    })

    it('reset during start: the late answer does not open the code step', async () => {
        const { deps, api } = setup()
        const pending = deferred()
        deps.start.mockReturnValue(pending.promise)
        const submitting = api.submit(FORM)

        api.reset()
        pending.resolve(started())
        await submitting

        expect(api.step.value).toBe('form')
    })

    it('reset during complete: a late success signs nobody in, a late error changes nothing', async () => {
        for (const late of [signedUp, failed(422, { status: 'error', details: {} })]) {
            const { deps, api } = setup()
            deps.start.mockResolvedValue(started())
            deps.confirm.mockResolvedValue(confirmedAnswer)
            const pending = deferred()
            deps.complete.mockReturnValue(pending.promise)
            await api.submit(FORM)
            const confirming = api.confirmCode('123456')
            await vi.waitFor(() => {
                expect(deps.complete).toHaveBeenCalled()
            })

            api.reset()
            pending.resolve(late)
            await confirming

            expect(deps.onSignedIn).not.toHaveBeenCalled()
            expect(api.step.value).toBe('form')
            expect(api.fieldErrors.value).toEqual({})
        }
    })

    it('reset during the session check: its result is dropped', async () => {
        const { deps, api } = setup()
        deps.start.mockResolvedValue(started())
        deps.confirm.mockResolvedValue(confirmedAnswer)
        deps.complete.mockResolvedValue(failed(409, { status: 'error', message: 'exists' }))
        const pending = deferred()
        deps.session.mockReturnValue(pending.promise)
        await api.submit(FORM)
        const confirming = api.confirmCode('123456')
        await vi.waitFor(() => {
            expect(deps.session).toHaveBeenCalled()
        })

        api.reset()
        pending.resolve(sessionOf(null))
        await confirming

        expect(deps.onAccountExists).not.toHaveBeenCalled()
        expect(deps.onSignedIn).not.toHaveBeenCalled()
    })
})
