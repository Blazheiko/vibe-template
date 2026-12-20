// @vitest-environment node
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parse } from 'vue/compiler-sfc'
import { describe, expect, it } from 'vitest'

// The field errors of the sign-in and registration forms are read with their field
// (`aria-describedby` to the error's id), and the form's own error is announced (`role="alert"`).
// Read from the templates: each field with an error state names the element that shows it.

const FORMS = [
    'LoginForm.vue',
    'ForgotPasswordFlow.vue',
    'RegisterForm.vue',
    'RegisterPhoneCode.vue',
]

interface Attr {
    name: string
    /** Undefined for an attribute written without a value. */
    value: string | undefined
}
interface TemplateNode {
    type: number
    tag?: string
    props?: {
        type: number
        name: string
        value?: { content: string }
        arg?: { content: string }
        exp?: { content: string }
    }[]
    children?: TemplateNode[]
}

/** Static attributes as written, bound ones as `:name` with their expression. */
const attrs = (node: TemplateNode): Attr[] =>
    (node.props ?? []).map((prop) =>
        prop.type === 6
            ? { name: prop.name, value: prop.value?.content }
            : {
                  name: prop.name === 'bind' ? `:${prop.arg?.content ?? ''}` : prop.name,
                  value: prop.exp?.content,
              },
    )
/** An attribute's value, its whitespace collapsed (Prettier wraps a long expression). */
const attr = (node: TemplateNode, name: string): string | undefined =>
    attrs(node)
        .find((a) => a.name === name)
        ?.value?.replace(/\s+/g, ' ')
        .trim()

const walk = (node: TemplateNode, visit: (node: TemplateNode) => void): void => {
    visit(node)
    for (const child of node.children ?? []) walk(child, visit)
}

const templateOf = (file: string): TemplateNode => {
    const source = readFileSync(fileURLToPath(new URL(`../${file}`, import.meta.url)), 'utf8')
    const { descriptor } = parse(source)
    if (descriptor.template === null) throw new Error(`${file}: no template`)
    return descriptor.template.ast as unknown as TemplateNode
}

describe.each(FORMS)('%s', (file) => {
    const root = templateOf(file)

    it('every field with an error state is described by that error', () => {
        const problems: string[] = []
        walk(root, (parent) => {
            for (const field of parent.children ?? []) {
                if (field.tag !== 'UiInput') continue
                const invalid = /^Boolean\((\w+)\)$/.exec(attr(field, ':invalid') ?? '')?.[1]
                if (invalid === undefined) continue
                const id = attr(field, 'id') ?? '?'
                const error = (parent.children ?? []).find(
                    (node) =>
                        attr(node, 'class')?.split(' ').includes('error-message') === true &&
                        attr(node, 'if') === invalid,
                )
                if (error === undefined) continue
                const errorId = attr(error, 'id')
                if (errorId !== `${id}-error`) {
                    problems.push(`${id}: its error has id ${String(errorId)}`)
                }
                if (attr(field, ':aria-describedby') !== `${invalid} ? '${id}-error' : undefined`) {
                    problems.push(`${id}: no aria-describedby to ${id}-error`)
                }
            }
        })
        expect(problems).toEqual([])
    })

    it('the form error is announced', () => {
        const silent: string[] = []
        walk(root, (node) => {
            const classes = attr(node, 'class')?.split(' ') ?? []
            if (classes.includes('form-error') && attr(node, 'role') !== 'alert') {
                silent.push(attr(node, 'if') ?? '?')
            }
        })
        expect(silent).toEqual([])
    })
})
