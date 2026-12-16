// What a key tool (`mfa:keys`, `queue:keys`) is asked to do.

export type MfaKeysMode = 'new' | 'rotate' | 'check'

export interface MfaKeysArgs {
    mode: MfaKeysMode
    /** Save the result to packages/backend/.env instead of printing it. */
    write: boolean
}

export const USAGE = 'Usage: pnpm --filter backend mfa:keys [--rotate] [--write] | --check'

export function parseMfaKeysArgs(args: readonly string[]): MfaKeysArgs {
    return parseKeyToolArgs(args, USAGE)
}

/** The arguments of a key tool (mfa:keys, queue:keys): the same flags, the tool's own usage line. */
export function parseKeyToolArgs(args: readonly string[], usage: string): MfaKeysArgs {
    const seen = new Set<string>()
    for (const arg of args) {
        if (arg !== '--rotate' && arg !== '--write' && arg !== '--check') {
            throw new Error(`Unknown argument "${arg}". ${usage}`)
        }
        if (seen.has(arg)) throw new Error(`${arg} is given twice. ${usage}`)
        seen.add(arg)
    }
    if (seen.has('--check') && seen.size > 1) {
        throw new Error(`--check takes no other argument. ${usage}`)
    }
    const mode: MfaKeysMode = seen.has('--check')
        ? 'check'
        : seen.has('--rotate')
          ? 'rotate'
          : 'new'
    return { mode, write: seen.has('--write') }
}
