import { describe, expect, it, vi } from 'vitest'

// The main client opens no connection on import (the route table imports it, and so does
// `pnpm openapi`); the process that uses Redis opens it with connectMainRedis().

const { instances } = vi.hoisted(() => ({
    instances: [] as {
        options: Record<string, unknown>
        status: string
        connect: () => Promise<void>
    }[],
}))

vi.mock('ioredis', () => ({
    Redis: class {
        status = 'wait'
        readonly options: Record<string, unknown>
        readonly connect = vi.fn(() => {
            this.status = 'connecting'
            return Promise.reject(new Error('refused'))
        })
        constructor(options: Record<string, unknown>) {
            this.options = options
            instances.push(this)
        }
        on(): this {
            return this
        }
    },
}))

const { connectMainRedis } = await import('./redis.js')

describe('the main Redis client', () => {
    it('is lazy: importing it connects nothing', () => {
        expect(instances).toHaveLength(1)
        expect(instances[0]?.options['lazyConnect']).toBe(true)
        expect(instances[0]?.connect).not.toHaveBeenCalled()
    })

    it('connectMainRedis opens it once and swallows a failed first attempt', async () => {
        connectMainRedis()
        connectMainRedis()
        await Promise.resolve()
        expect(instances[0]?.connect).toHaveBeenCalledTimes(1)
    })
})
