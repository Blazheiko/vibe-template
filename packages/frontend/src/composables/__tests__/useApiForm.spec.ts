// @vitest-environment node
import { effectScope } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { adminContracts } from 'shared/contracts'

const callApi = vi.hoisted(() => vi.fn())
vi.mock('@/utils/api-client', () => ({ callApi }))

const { useApiForm } = await import('../useApiForm')
const { reauthState, withReauth } = await import('../useReauth')

// The behaviour of useApiForm (docs/adr/0010-frontend-data-layer.md), one test a line.

interface Deferred<T> {
    promise: Promise<T>
    resolve: (value: T) => void
}
const defer = <T>(): Deferred<T> => {
    let resolve!: (value: T) => void
    const promise = new Promise<T>((r) => {
        resolve = r
    })
    return { promise, resolve }
}

const ok = { data: { status: 'success', user: { id: '7', role: 'kb_editor' } }, error: null }
const refused = (details: unknown, over: Record<string, unknown> = {}, transportCode = 400) => ({
    data: { status: 'error', code: 'validation_error', message: 'Invalid', details, ...over },
    error: { message: 'Invalid', transportCode },
})
const validation = (issues: { path: string; message: string }[]) =>
    refused({ kind: 'validation', messages: issues.map((i) => i.message), issues })

const input = { params: { id: '7' }, body: { role: 'kb_editor' } } as never
const setup = (options: Parameters<typeof useApiForm>[1] = {}) => {
    const scope = effectScope()
    const form = scope.run(() => useApiForm(adminContracts.setUserRole, options))
    if (form === undefined) throw new Error('no form')
    return { form, scope }
}

describe('useApiForm', () => {
    beforeEach(() => callApi.mockReset())

    it('is busy while the request runs and returns the success with its data', async () => {
        const answer = defer<unknown>()
        callApi.mockReturnValueOnce(answer.promise)
        const { form } = setup()
        const sending = form.submit(input)
        expect(form.busy.value).toBe(true)
        answer.resolve(ok)
        const result = await sending
        expect(form.busy.value).toBe(false)
        expect(result).toMatchObject({ status: 'success', data: { user: { role: 'kb_editor' } } })
        expect(callApi.mock.calls[0]?.[1]).toEqual(input)
    })

    it('sends one request for a second submit while one runs', async () => {
        const answer = defer<unknown>()
        callApi.mockReturnValueOnce(answer.promise)
        const { form } = setup()
        const first = form.submit(input)
        expect(await form.submit(input)).toEqual({ status: 'ignored' })
        answer.resolve(ok)
        await first
        expect(callApi).toHaveBeenCalledTimes(1)
    })

    it('puts the first message of a field issue under its field, and leaves the form without error', async () => {
        callApi.mockResolvedValueOnce(
            validation([
                { path: 'role', message: 'Pick a role' },
                { path: 'role', message: 'Second' },
                { path: 'reason', message: 'Too short' },
            ]),
        )
        const { form } = setup()
        const result = await form.submit(input)
        expect(form.fieldErrors.value).toEqual({ role: 'Pick a role', reason: 'Too short' })
        expect(form.formError.value).toBeNull()
        expect(result.status).toBe('error')
    })

    it('puts an issue of the whole payload (path "") into the form error', async () => {
        callApi.mockResolvedValueOnce(validation([{ path: '', message: 'Body is empty' }]))
        const { form } = setup()
        await form.submit(input)
        expect(form.formError.value).toBe('Body is empty')
        expect(form.fieldErrors.value).toEqual({})
    })

    it('puts an issue of a path the form does not have into the form error', async () => {
        callApi.mockResolvedValueOnce(
            validation([
                { path: 'role', message: 'Pick a role' },
                { path: 'extra.x', message: 'Unknown field' },
            ]),
        )
        const { form } = setup({ fields: ['role'] })
        await form.submit(input)
        expect(form.fieldErrors.value).toEqual({ role: 'Pick a role' })
        expect(form.formError.value).toBe('Unknown field')
    })

    it('falls back to the message of the answer when there are no issues', async () => {
        callApi.mockResolvedValueOnce(refused({ kind: 'validation', messages: ['x'] }))
        const { form } = setup()
        await form.submit(input)
        expect(form.formError.value).toBe('Invalid')
        expect(form.fieldErrors.value).toEqual({})
    })

    it('keeps a business reason out of the fields and lets errorText word it', async () => {
        callApi.mockResolvedValueOnce(
            refused(undefined, { code: 'conflict', reason: 'last_admin' }, 409),
        )
        const { form } = setup({
            errorText: (error) =>
                error.reason === 'last_admin'
                    ? 'The last administrator keeps the role.'
                    : undefined,
        })
        const result = await form.submit(input)
        expect(form.formError.value).toBe('The last administrator keeps the role.')
        expect(form.fieldErrors.value).toEqual({})
        expect(result).toMatchObject({ status: 'error', error: { reason: 'last_admin' } })
    })

    it('clears the errors when the next submit starts and when the next succeeds', async () => {
        callApi.mockResolvedValueOnce(validation([{ path: 'role', message: 'Pick a role' }]))
        const { form } = setup()
        await form.submit(input)
        const answer = defer<unknown>()
        callApi.mockReturnValueOnce(answer.promise)
        const again = form.submit(input)
        expect(form.fieldErrors.value).toEqual({})
        answer.resolve(ok)
        await again
        expect(form.formError.value).toBeNull()
    })

    it('reset() clears the errors and drops the answer of the request in flight', async () => {
        const answer = defer<unknown>()
        callApi.mockReturnValueOnce(answer.promise)
        const { form } = setup()
        const sending = form.submit(input)
        const signal = (callApi.mock.calls[0]?.[2] as { signal: AbortSignal }).signal
        form.reset()
        expect(signal.aborted).toBe(true)
        expect(form.busy.value).toBe(false)
        answer.resolve(validation([{ path: 'role', message: 'late' }]))
        expect(await sending).toEqual({ status: 'ignored' })
        expect(form.fieldErrors.value).toEqual({})
    })

    it('drops the answer when its scope stops', async () => {
        const answer = defer<unknown>()
        callApi.mockReturnValueOnce(answer.promise)
        const { form, scope } = setup()
        const sending = form.submit(input)
        scope.stop()
        answer.resolve(ok)
        expect(await sending).toEqual({ status: 'ignored' })
    })

    describe('around: a step-up dialog in the middle (withReauth)', () => {
        const reauthRequired = refused(
            { kind: 'reauth_required', proofs: ['password'] },
            { code: 'forbidden', reason: 'reauth_required' },
            403,
        )
        const around = (flags: { signInAgain: boolean }) => async (run: () => Promise<never>) => {
            const outcome = await withReauth(run)
            flags.signInAgain = outcome.signInAgain
            return outcome.response
        }

        it('stays busy through the dialog, sends again after it, and succeeds', async () => {
            callApi.mockResolvedValueOnce(reauthRequired).mockResolvedValueOnce(ok)
            const { form } = setup()
            const flags = { signInAgain: false }
            const sending = form.submit(input, { around: around(flags) as never })
            await vi.waitFor(() => {
                expect(reauthState.open).toBe(true)
            })
            expect(form.busy.value).toBe(true)
            expect(await form.submit(input)).toEqual({ status: 'ignored' })
            reauthState.resolve?.(true)
            const result = await sending
            expect(result.status).toBe('success')
            expect(callApi).toHaveBeenCalledTimes(2)
            expect(form.busy.value).toBe(false)
        })

        it('returns the first refusal when the dialog is cancelled', async () => {
            callApi.mockResolvedValueOnce(reauthRequired)
            const { form } = setup({ errorText: () => 'Confirm it is you.' })
            const flags = { signInAgain: false }
            const sending = form.submit(input, { around: around(flags) as never })
            await vi.waitFor(() => {
                expect(reauthState.open).toBe(true)
            })
            reauthState.resolve?.(false)
            const result = await sending
            expect(result).toMatchObject({ status: 'error', error: { reason: 'reauth_required' } })
            expect(form.formError.value).toBe('Confirm it is you.')
            expect(flags.signInAgain).toBe(false)
            expect(callApi).toHaveBeenCalledTimes(1)
        })

        it('tells the caller to sign in again when no dialog can help', async () => {
            callApi.mockResolvedValueOnce(
                refused(undefined, { code: 'forbidden', reason: 'sign_in_again_required' }, 403),
            )
            const { form } = setup()
            const flags = { signInAgain: false }
            const result = await form.submit(input, { around: around(flags) as never })
            expect(flags.signInAgain).toBe(true)
            expect(result.status).toBe('error')
            expect(reauthState.open).toBe(false)
        })
    })
})
