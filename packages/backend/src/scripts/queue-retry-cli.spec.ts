import { describe, expect, it, vi } from 'vitest'

import { runQueueRetry } from './queue-retry-cli.js'

const output = () => ({ print: vi.fn(), printError: vi.fn() })

describe('queue:retry (feat-448)', () => {
    it('needs exactly one job id', async () => {
        for (const args of [[], ['x'], ['1', '2'], ['-1']]) {
            const out = output()
            expect(await runQueueRetry(args, out, vi.fn())).toBe(1)
            expect(out.printError).toHaveBeenCalledWith(expect.stringContaining('Usage'))
        }
    })

    it('puts a dead plain job back', async () => {
        const out = output()
        const retry = vi.fn().mockResolvedValue({ status: 'requeued', name: 'email.notice' })
        expect(await runQueueRetry(['42'], out, retry)).toBe(0)
        expect(retry).toHaveBeenCalledWith(42n)
        expect(out.print).toHaveBeenCalledWith(expect.stringContaining('pending again'))
    })

    it('refuses a sensitive job: its payload was cleared, the action is repeated instead', async () => {
        const out = output()
        const retry = vi.fn().mockResolvedValue({ status: 'payload_cleared', name: 'email.reset' })
        expect(await runQueueRetry(['7'], out, retry)).toBe(1)
        expect(out.printError).toHaveBeenCalledWith(
            expect.stringMatching(/payload was cleared.*Repeat the action/),
        )
    })

    it.each([
        [{ status: 'not_found' }, /No queue job 7/],
        [{ status: 'not_dead', current: 'running' }, /is running, not dead/],
    ])('reports %o', async (result, message) => {
        const out = output()
        expect(await runQueueRetry(['7'], out, vi.fn().mockResolvedValue(result))).toBe(1)
        expect(out.printError).toHaveBeenCalledWith(expect.stringMatching(message))
    })
})
