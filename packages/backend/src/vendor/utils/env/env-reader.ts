import { parseBoolean } from './parse-boolean.js'
import { parseInteger } from './read-int.js'
import type { IntRange } from './read-int.js'
import {
    checkEnvGroup,
    declareEnv,
    emptyValueError,
    isBlank,
    type EmptySemantics,
    type EnvSpec,
} from './env-semantics.js'

/**
 * Reads typed values from an environment and keeps the problems it finds, so that a config module
 * reports all of them at once through `validateRuntimeConfig` instead of crashing on the first.
 *
 * Every read applies the empty-value semantics `spec` declares for the variable
 * (vendor/utils/env/env-semantics.ts): a missing or blank value is the fallback under `default`
 * and `disable`, a config error under `error`. Reading a variable `spec` does not declare throws:
 * a programming error, caught by the module's own tests.
 */
export interface EnvReader {
    int(name: string, fallback: number, range: IntRange): number
    bool(name: string, fallback: boolean): boolean
    /**
     * The value as written (`fallback` when missing or blank). `expected` describes a valid value
     * for the error of a blank one under `error`.
     */
    string(name: string, fallback: string, expected?: string): string
    /** The value trimmed, or `undefined` when missing or blank (an error too under `error`). */
    optional(name: string, expected?: string): string | undefined
    /**
     * Variables that only work together (every one `disable`): `true` when all are set, `false`
     * when none is, and a config error listing the missing ones when only some are.
     */
    group(label: string, names: readonly string[]): boolean
    /** Adds a problem a module found itself (an unknown mode, a malformed list). */
    report(problem: string | null): void
    /** Every problem found so far, joined, or `null`. */
    readonly error: string | null
}

export function createEnvReader(
    env: Readonly<Record<string, string | undefined>> = process.env,
    spec: EnvSpec = {},
): EnvReader {
    declareEnv(spec)
    const errors: string[] = []
    // The same variable can be read twice (a shared window); say it once
    const report = (error: string | null): void => {
        if (error !== null && !errors.includes(error)) errors.push(error)
    }
    const semanticsOf = (name: string): EmptySemantics => {
        const semantics = spec[name]
        if (semantics === undefined) {
            throw new Error(`${name} is read without a declared empty-value semantics`)
        }
        return semantics
    }

    return {
        int(name, fallback, range): number {
            const result = parseInteger(name, env[name], fallback, range, semanticsOf(name))
            report(result.error)
            return result.value
        },
        bool(name, fallback): boolean {
            const result = parseBoolean(name, env[name], fallback, semanticsOf(name))
            report(result.error)
            return result.value
        },
        string(name, fallback, expected = 'a value'): string {
            const raw = env[name]
            const semantics = semanticsOf(name)
            if (raw !== undefined && !isBlank(raw)) return raw
            if (raw !== undefined && semantics === 'error') {
                report(emptyValueError(name, expected, fallback === '' ? undefined : fallback))
            }
            return fallback
        },
        optional(name, expected = 'a value'): string | undefined {
            const raw = env[name]
            const semantics = semanticsOf(name)
            if (raw !== undefined && !isBlank(raw)) return raw.trim()
            if (raw !== undefined && semantics === 'error') report(emptyValueError(name, expected))
            return undefined
        },
        group(label, names): boolean {
            for (const name of names) {
                if (semanticsOf(name) !== 'disable') {
                    throw new Error(`${name} is in the group ${label}, so its semantics is disable`)
                }
            }
            const result = checkEnvGroup(env, label, names)
            report(result.error)
            return result.active
        },
        report,
        get error(): string | null {
            return errors.length > 0 ? errors.join('; ') : null
        },
    }
}
