// @vitest-environment node
import { describe, expect, it } from 'vitest'

import appConfig from '../../vite.config'
import workerConfig from '../../vite.sw.config'

// feat-306: env.d.ts declares BUILD_TIMESTAMP a string. The page sends its value to the service
// worker and compares it with the worker's own (sw-manager.ts), and the worker names its cache
// with it, so both bundles must define the same type: a number in one of them never equals the
// string of the other.

const defined = (define: Record<string, unknown> | undefined): unknown =>
    JSON.parse(String(define?.BUILD_TIMESTAMP))

describe('BUILD_TIMESTAMP', () => {
    it.each([
        ['vite.config.ts', appConfig.define],
        ['vite.sw.config.ts', workerConfig.define],
    ])('%s defines it as a string of digits', (_file, define) => {
        const value = defined(define)
        expect(typeof value).toBe('string')
        expect(value).toMatch(/^\d+$/)
    })
})
