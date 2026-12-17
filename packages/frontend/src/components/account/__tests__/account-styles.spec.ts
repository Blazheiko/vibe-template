// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * feat-306 (review item 6): the account sections' parts draw their controls with the UI kit
 * (UiButton, UiInput) and the shared look of account-sections.css. Classes that no stylesheet
 * defines (`.secondary-button`, …) left native, unstyled buttons.
 */

const DIR = fileURLToPath(new URL('../', import.meta.url))

const components = readdirSync(DIR)
    .filter((name) => name.endsWith('.vue'))
    .map((name) => ({ name, text: readFileSync(join(DIR, name), 'utf8') }))

const templateOf = (text: string): string => /<template>([\s\S]*)<\/template>/.exec(text)?.[1] ?? ''

describe('account section parts (feat-306)', () => {
    it('use no button classes that no stylesheet defines', () => {
        const offenders = components
            .filter(({ text }) => /\b(primary|secondary|danger)-button\b/.test(templateOf(text)))
            .map(({ name }) => name)
        expect(offenders).toEqual([])
    })

    it('draw text fields with UiInput, not a raw <input>', () => {
        // Checkboxes, radios, ranges and file pickers stay native.
        const offenders = components
            .filter(({ text }) =>
                [...templateOf(text).matchAll(/<input\b[^>]*>/g)].some(
                    ([tag]) => !/type="(checkbox|radio|range|file)"/.test(tag),
                ),
            )
            .map(({ name }) => name)
        expect(offenders).toEqual([])
    })

    it('style .form-message and .status-warning where they use them', () => {
        // The shared look of account-sections.css, or (a part with a layout of its own) a rule
        // in its own <style>.
        const styles = (text: string, name: string) =>
            text.includes('<style scoped src="./account-sections.css">') ||
            new RegExp(`\\.${name}\\s*\\{`).test(text.replace(/<template>[\s\S]*<\/template>/, ''))
        const offenders = components
            .filter(({ text }) =>
                ['form-message', 'status-warning'].some(
                    (name) =>
                        new RegExp(`\\b${name}\\b`).test(templateOf(text)) && !styles(text, name),
                ),
            )
            .map(({ name }) => name)
        expect(offenders).toEqual([])
    })

    it('space a message from what comes before it', () => {
        const css = readFileSync(join(DIR, 'account-sections.css'), 'utf8')
        expect(css).toMatch(
            /\.form-message:not\(:first-child\)\s*\{\s*margin-top:\s*var\(--space-3\);/,
        )
        // Scoped CSS drops a leading `*` and leaves `+ .x[data-v-…]`, which the build refuses.
        expect(css).not.toMatch(/^\s*\*\s*[+~>]/m)
        expect(css).toMatch(/\.status-warning\s*\{\s*color:\s*var\(--warning-text\);/)
    })
})
