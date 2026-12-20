import { readdirSync, readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'

import { DATABASE_ENV_SPEC } from '#config/database.js'
import { declaredEnv, envDeclarationConflicts } from '#vendor/utils/env/env-semantics.js'

// Every variable of the env templates has a declared empty-value semantics
// (vendor/utils/env/env-semantics.ts), and every variable the code declares is listed in one of
// the templates: a new variable without either fails here.

const BACKEND = new URL('../../', import.meta.url)
const TEMPLATES = ['.env.example', '.env.optional.example'] as const

/** `NAME=` lines of a template, a commented `# NAME=value` example included. */
const templateVariables = (file: string): Map<string, string> => {
    const variables = new Map<string, string>()
    for (const line of readFileSync(new URL(file, BACKEND), 'utf8').split('\n')) {
        const match = /^(?:# ?)?([A-Z][A-Z0-9_]*)=(.*)$/.exec(line)
        if (match?.[1] !== undefined && !variables.has(match[1])) {
            variables.set(match[1], (match[2] ?? '').replace(/^"|"$/g, '').trim())
        }
    }
    return variables
}

/** The variables `make env` fills in a new .env (secretsFor of scripts/env-init.mjs). */
const filledByMakeEnv = (): Set<string> => {
    const source = readFileSync(new URL('../../scripts/env-init.mjs', BACKEND), 'utf8')
    const body = /export function secretsFor[^{]*\{([\s\S]*?)\n\}/.exec(source)?.[1] ?? ''
    return new Set([...body.matchAll(/^\s+([A-Z][A-Z0-9_]*):/gm)].map((match) => match[1] ?? ''))
}

/**
 * Variables the code declares that no template lists, with the reason: each is set by the
 * runtime or a test harness, never by a copy of a template. A variable a module's manifest
 * strips from a template (modules/NAME/module.json `env`) is declared in that module's own
 * config file, so a project without the module neither declares nor lists it.
 */
const NOT_IN_TEMPLATES: ReadonlyMap<string, string> = new Map([
    ['NODE_ENV', 'set by the Dockerfile and the compose files; APP_ENV is the template setting'],
])

beforeAll(async () => {
    // Every config module declares its variables when it is loaded.
    const dir = new URL('./', import.meta.url)
    const modules = readdirSync(dir).filter(
        (name) => name.endsWith('.ts') && !name.endsWith('.spec.ts'),
    )
    for (const name of modules) await import(new URL(name, dir).href)
})

describe('empty-value semantics of the env templates', () => {
    it.each(TEMPLATES)('declares every variable of %s', (file) => {
        const missing = [...templateVariables(file).keys()].filter(
            (name) => !declaredEnv().has(name),
        )
        expect(missing, `declare them with declareEnv in the module that reads them`).toEqual([])
    })

    it('lists every declared variable in one of the templates', () => {
        const listed = new Set(TEMPLATES.flatMap((file) => [...templateVariables(file).keys()]))
        const declared = new Set([...declaredEnv().keys(), ...Object.keys(DATABASE_ENV_SPEC)])
        const missing = [...declared]
            .filter((name) => !listed.has(name) && !NOT_IN_TEMPLATES.has(name))
            .sort()
        expect(missing, `add them to .env.example (required) or .env.optional.example`).toEqual([])
    })

    it('keeps the allow-list of unlisted variables to declared, unlisted ones', () => {
        const listed = new Set(TEMPLATES.flatMap((file) => [...templateVariables(file).keys()]))
        const stale = [...NOT_IN_TEMPLATES.keys()].filter(
            (name) => !declaredEnv().has(name) || listed.has(name),
        )
        expect(stale).toEqual([])
    })

    it('declares no variable twice with different semantics', () => {
        expect(envDeclarationConflicts()).toEqual([])
    })

    // An `error` variable left empty in a template would stop a copy of it from starting.
    it.each(TEMPLATES)('gives every error variable of %s a value, or make env does', (file) => {
        const filled = filledByMakeEnv()
        const emptyErrors = [...templateVariables(file)]
            .filter(([name, value]) => declaredEnv().get(name) === 'error' && value === '')
            .map(([name]) => name)
            .filter((name) => !filled.has(name))
        expect(emptyErrors).toEqual([])
    })

    it('reads make env from scripts/env-init.mjs', () => {
        expect(filledByMakeEnv()).toContain('QUEUE_PAYLOAD_KEYS')
    })
})
