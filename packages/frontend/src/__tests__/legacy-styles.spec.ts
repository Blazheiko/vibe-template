// @vitest-environment node
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * feat-307: the styles from before the design tokens (feat-297) are gone. A button is UiButton,
 * and a size follows the user's font size through `rem`, not through a hand-made scale
 * (`calc(Npx * var(--app-font-scale))`). The browser side of the scaling is
 * e2e/mock/font-scale.spec.ts.
 */

const SRC = fileURLToPath(new URL('../', import.meta.url))

const sourceFiles = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) return name === '__tests__' ? [] : sourceFiles(path)
        return /\.(css|vue|ts)$/.test(name) ? [path] : []
    })

const offenders = (pattern: RegExp): string[] =>
    sourceFiles(SRC)
        .filter((path) => pattern.test(readFileSync(path, 'utf8')))
        .map((path) => path.slice(SRC.length))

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
