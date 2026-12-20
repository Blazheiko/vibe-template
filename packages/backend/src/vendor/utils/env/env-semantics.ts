/**
 * What an empty value (`NAME=`, or only whitespace) of an environment variable means. Every
 * variable a config module reads declares one (documentation/backend/configuration.md):
 *
 * - `default`: the code default, the same as an absent variable;
 * - `disable`: the feature the variable belongs to is off (an empty key, an empty list);
 * - `error`: a configuration error that stops the start; an absent variable still takes the
 *   code default, so only a value written empty by mistake is refused.
 */
export type EmptySemantics = 'default' | 'disable' | 'error'

/** The empty-value semantics of the variables one config module reads, by name. */
export type EnvSpec = Readonly<Record<string, EmptySemantics>>

const declared = new Map<string, EmptySemantics>()
const conflicts: string[] = []

/**
 * Records the semantics of `spec` in the process-wide list that the template coverage test reads
 * (src/config/env-semantics.spec.ts) and returns `spec`. A variable declared twice with two
 * different semantics is kept as a conflict, which that test refuses.
 */
export function declareEnv<const T extends EnvSpec>(spec: T): T {
    for (const [name, semantics] of Object.entries(spec)) {
        const known = declared.get(name)
        if (known === undefined) declared.set(name, semantics)
        else if (known !== semantics) conflicts.push(`${name}: ${known} and ${semantics}`)
    }
    return spec
}

/** Every variable declared so far in this process, with its semantics. */
export function declaredEnv(): ReadonlyMap<string, EmptySemantics> {
    return declared
}

/** Variables declared with two different semantics. */
export function envDeclarationConflicts(): readonly string[] {
    return conflicts
}

/** A missing value, or one that is only whitespace. */
export function isBlank(raw: string | undefined): boolean {
    return raw === undefined || raw.trim() === ''
}

/** The error of a value written empty where its semantics is `error`. */
export function emptyValueError(name: string, expected: string, fallback?: string): string {
    const otherwise =
        fallback === undefined ? '' : ` or remove the line to use the default ${fallback}`
    return `${name} is empty: set ${expected}${otherwise}`
}

/**
 * A group of variables that only work together (the keys of a provider). The group is active when
 * at least one of `required` is set; then every one of them must be, and the missing ones are
 * listed. Variables with a default are not passed here: they do not switch a group on.
 *
 * @returns `active`: every variable is set; `error`: the group is partly filled
 */
export function checkEnvGroup(
    env: Readonly<Record<string, string | undefined>>,
    label: string,
    required: readonly string[],
): { active: boolean; error: string | null } {
    const set = required.filter((name) => !isBlank(env[name]))
    if (set.length === 0) return { active: false, error: null }
    const missing = required.filter((name) => isBlank(env[name]))
    if (missing.length === 0) return { active: true, error: null }
    return {
        active: false,
        error: `${label} is partly configured: ${set.join(', ')} ${set.length === 1 ? 'is' : 'are'} set, missing ${missing.join(', ')} (set them, or clear ${set.join(', ')} to turn ${label} off)`,
    }
}
