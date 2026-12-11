import { afterEach, describe, expect, it, vi } from 'vitest'

import { applyDocRoutesEnv, DOC_ROUTES_CASES } from '../../../test-support/doc-routes-cases.js'
import { docRoutesPolicy, docRoutesRefusalMessage } from './doc-routes-policy.js'

let restore: (() => void) | undefined

afterEach(() => {
    restore?.()
    restore = undefined
    vi.resetModules()
})

describe('docRoutesPolicy read from the config', () => {
    it.each(DOC_ROUTES_CASES)('$name → $expected', async (testCase) => {
        restore = applyDocRoutesEnv(testCase)
        const { default: appConfig } = await import('#config/app.js')
        expect(docRoutesPolicy(appConfig.env, appConfig)).toBe(testCase.expected)
    })
})

describe('docRoutesRefusalMessage', () => {
    it('names the reason and the way out', () => {
        expect(
            docRoutesRefusalMessage('staging', { docPage: true, isProductionLike: false }),
        ).toMatch(
            /^DOC_PAGE=true is not allowed in APP_ENV="staging".*local\|development\|dev.*DOC_PAGE/,
        )
        expect(
            docRoutesRefusalMessage(undefined, { docPage: true, isProductionLike: false }),
        ).toContain('an environment without APP_ENV')
        expect(docRoutesRefusalMessage('dev', { docPage: true, isProductionLike: true })).toContain(
            'a production-like environment',
        )
    })
})
