import { afterEach, describe, expect, it, vi } from 'vitest'

import type { HttpContext } from '#vendor/types/types.js'

// GET /ping answers without looking at anything; GET /ready answers 503 when a dependency does not.
const check = vi.fn()
vi.mock('./readiness-service.js', () => ({ readinessService: { check } }))

const { default: HealthController } = await import('./health-controller.js')

const contextOf = (): HttpContext => ({ responseData: { status: 200 } }) as unknown as HttpContext

afterEach(() => {
    vi.clearAllMocks()
})

describe('HealthController', () => {
    it('ping answers ok and checks no dependency', () => {
        expect(HealthController.ping()).toEqual({ status: 'ok' })
        expect(check).not.toHaveBeenCalled()
    })

    it('ready answers 200 ok when PostgreSQL and Redis answer', async () => {
        check.mockResolvedValue({ ready: true })
        const context = contextOf()

        await expect(HealthController.ready(context)).resolves.toEqual({ status: 'ok' })
        expect(context.responseData.status).toBe(200)
    })

    it('ready answers 503 unavailable otherwise', async () => {
        check.mockResolvedValue({ ready: false })
        const context = contextOf()

        await expect(HealthController.ready(context)).resolves.toEqual({ status: 'unavailable' })
        expect(context.responseData.status).toBe(503)
    })
})
