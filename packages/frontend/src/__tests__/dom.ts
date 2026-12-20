import type { DOMWrapper } from '@vue/test-utils'

/** Anything a button can be looked up in: a mounted component or a part of it. */
interface HasButtons {
    findAll: (selector: 'button') => DOMWrapper<HTMLButtonElement>[]
}

/**
 * The button whose text is `name` (trimmed, whole) or matches it: the name the user reads, not a
 * class of the markup. A missing button fails with the texts of the buttons there are, so a click
 * never goes nowhere (`find(...)?.trigger('click')` passes without clicking anything).
 */
export function buttonByText(
    within: HasButtons,
    name: string | RegExp,
): DOMWrapper<HTMLButtonElement> {
    const buttons = within.findAll('button')
    const found = buttons.find((button) => {
        const text = button.text().trim()
        return typeof name === 'string' ? text === name : name.test(text)
    })
    if (found === undefined) {
        const texts = buttons.map((button) => JSON.stringify(button.text().trim())).join(', ')
        throw new Error(`no button ${String(name)}; the buttons are: ${texts || 'none'}`)
    }
    return found
}
