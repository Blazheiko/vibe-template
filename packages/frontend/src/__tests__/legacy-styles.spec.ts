// @vitest-environment node
// @vitest-environment node
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { filesMatching, SRC } from './source-files'

/**
 * feat-307: the styles from before the design tokens (feat-297) are gone. A button is UiButton,
 * and a size follows the user's font size through `rem`, not through a hand-made scale
 * (`calc(Npx * var(--app-font-scale))`). The browser side of the scaling is
 * e2e/mock/font-scale.spec.ts.
 */

const offenders = (pattern: RegExp): string[] => filesMatching(pattern, /\.(css|vue|ts)$/)

describe('legacy styles (feat-307)', () => {
    it('shared-components.css is gone', () => {
        expect(existsSync(join(SRC, 'shared-components.css'))).toBe(false)
        expect(offenders(/shared-components\.css/)).toEqual([])
    })

    it('no component uses the global .btn-primary / .btn-secondary / .btn-danger classes', () => {
        expect(offenders(/\bbtn-(primary|secondary|danger)\b/)).toEqual([])
    })

    it('no style scales a px size by --app-font-scale, and nothing sets it', () => {
        expect(offenders(/--app-font-scale/)).toEqual([])
    })
})
