// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// feat-299 (story 60): every text field of the auth modals is a UiInput, so it has the look of
// the rest of the app (neutral surface, accent focus) and no field styles of its own. Only the
// checkboxes stay native <input>.
const AUTH_DIR = fileURLToPath(new URL('../auth', import.meta.url))
const FORMS = readdirSync(AUTH_DIR).filter((name) => name.endsWith('.vue'))

const template = (name: string): string => {
    const text = readFileSync(join(AUTH_DIR, name), 'utf8')
    return text.slice(text.indexOf('<template>'))
}

describe('auth modal fields', () => {
    it.each(FORMS)('%s has no raw text <input>', (name) => {
        const raw = [...template(name).matchAll(/<input\b[^>]*>/g)].map(([tag]) => tag)
        expect(raw.filter((tag) => !tag.includes('type="checkbox"'))).toEqual([])
    })

    it('auth-forms.css styles no text input of its own', () => {
        const css = readFileSync(
            fileURLToPath(new URL('../../assets/auth-forms.css', import.meta.url)),
            'utf8',
        )
        expect(css).not.toMatch(/input\[type=|#login-identifier|input\[id/)
    })
})
