import { readFileSync } from 'node:fs'

import { Ajv2020, type ErrorObject } from 'ajv/dist/2020.js'

// Validation of an OpenAPI 3.1 document for the tests: the document against the official
// OpenAPI 3.1 schema (openapi-3.1.schema.json: https://spec.openapis.org/oas/3.1/schema/2022-10-07,
// Apache-2.0, OpenAPI Initiative), then every Schema Object in it against JSON Schema 2020-12,
// which the official schema leaves unchecked, and a check that every `$ref` resolves.

// The official schema points a Schema Object at `$dynamicRef: '#meta'`, whose only anchor in it is
// `$defs/schema`. Ajv does not count the properties evaluated through a `$dynamicRef` for
// `unevaluatedProperties` and refuses valid documents, so the reference is read as the plain
// `$ref` it resolves to without an extending dialect.
const OPENAPI_31_SCHEMA: unknown = JSON.parse(
    readFileSync(new URL('./openapi-3.1.schema.json', import.meta.url), 'utf8').replaceAll(
        '"$dynamicRef": "#meta"',
        '"$ref": "#/$defs/schema"',
    ),
)

const describeErrors = (errors: ErrorObject[] | null | undefined): string[] =>
    (errors ?? []).map(
        (error) => `${error.instancePath === '' ? '/' : error.instancePath} ${error.message ?? ''}`,
    )

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Every `schema` of a parameter, media type or component, with where it is. */
function schemasOf(document: Record<string, unknown>): [string, unknown][] {
    const found: [string, unknown][] = []
    const walk = (value: unknown, where: string): void => {
        if (Array.isArray(value)) {
            value.forEach((item, index) => {
                walk(item, `${where}/${String(index)}`)
            })
            return
        }
        if (!isRecord(value)) return
        for (const [key, child] of Object.entries(value)) {
            if (key === 'schema') found.push([`${where}/schema`, child])
            else walk(child, `${where}/${key}`)
        }
    }
    walk(document['paths'], '#/paths')
    const components = document['components']
    if (isRecord(components) && isRecord(components['schemas'])) {
        for (const [name, schema] of Object.entries(components['schemas'])) {
            found.push([`#/components/schemas/${name}`, schema])
        }
    }
    return found
}

function refsOf(value: unknown, refs = new Set<string>()): Set<string> {
    if (Array.isArray(value)) value.forEach((item) => refsOf(item, refs))
    else if (isRecord(value)) {
        for (const [key, child] of Object.entries(value)) {
            if (key === '$ref' && typeof child === 'string') refs.add(child)
            else refsOf(child, refs)
        }
    }
    return refs
}

function resolvePointer(document: unknown, ref: string): unknown {
    if (!ref.startsWith('#/')) return undefined
    return ref
        .slice(2)
        .split('/')
        .map((part) => part.replaceAll('~1', '/').replaceAll('~0', '~'))
        .reduce<unknown>((node, part) => (isRecord(node) ? node[part] : undefined), document)
}

/** The problems of a document; empty when it is a valid OpenAPI 3.1 document. */
export function openApiProblems(document: unknown): string[] {
    const ajv = new Ajv2020({ strict: false, allErrors: true, validateFormats: false })
    const validate = ajv.compile(OPENAPI_31_SCHEMA as object)
    if (!validate(document)) return describeErrors(validate.errors)
    if (!isRecord(document)) return ['not an object']

    const problems: string[] = []
    for (const [where, schema] of schemasOf(document)) {
        if (ajv.validateSchema(schema as object) !== true) {
            problems.push(...describeErrors(ajv.errors).map((error) => `${where}: ${error}`))
        }
    }
    for (const ref of refsOf(document)) {
        if (resolvePointer(document, ref) === undefined) problems.push(`unresolved $ref ${ref}`)
    }
    return problems
}

/**
 * A validator for a Schema Object of the document: its `$ref`s into the components resolved.
 * For the conformance tests, which check a real answer against what the document describes.
 */
export function schemaValidator(
    document: Record<string, unknown>,
    schema: unknown,
): (value: unknown) => string[] {
    const ajv = new Ajv2020({ strict: false, allErrors: true, validateFormats: false })
    // Only the components: a `$ref` of the document points there (#/components/schemas/…).
    ajv.addSchema({ $id: 'openapi-document', components: document['components'] })
    const rewrite = (value: unknown): unknown => {
        if (Array.isArray(value)) return value.map(rewrite)
        if (!isRecord(value)) return value
        return Object.fromEntries(
            Object.entries(value).map(([key, child]) => [
                key,
                key === '$ref' && typeof child === 'string' && child.startsWith('#/')
                    ? `openapi-document${child}`
                    : rewrite(child),
            ]),
        )
    }
    const validate = ajv.compile(rewrite(schema) as object)
    return (value) => (validate(value) ? [] : describeErrors(validate.errors))
}
