import { existsSync, readFileSync } from 'node:fs'

import { parseKeyToolArgs } from './mfa-keys-args.js'
import { readEnvKey, setEnvKey, updateFileAtomically } from './mfa-keys-env.js'
import {
    checkQueueDedupeKey,
    checkQueuePayloadKeys,
    DEDUPE_KEY,
    newQueueDedupeKey,
    newQueuePayloadKeys,
    PAYLOAD_KEYS,
    rotateQueuePayloadKeys,
} from './queue-keys-list.js'

// What `queue:keys` does, apart from the process (queue-keys.ts). The current values are the ones
// the server would read: the shell's when a variable is set there (even empty, dotenv never
// overrides it), else the .env file read with dotenv.

export const QUEUE_KEYS_USAGE =
    'Usage: pnpm --filter backend queue:keys [--rotate] [--write] | --check'

export interface QueueKeysRun {
    code: 0 | 1
    out: string[]
    err: string[]
}

export interface QueueKeysInput {
    args: readonly string[]
    shell: Readonly<Record<string, string | undefined>>
    envPath: string
    random?: (size: number) => Buffer
}

const failed = (message: string): QueueKeysRun => ({ code: 1, out: [], err: [message] })

type Plan = { ok: true; values: [string, string][]; notes: string[] } | { ok: false; error: string }

/** What a run changes, from the current values: new keys where none is set, or a rotation. */
function plan(
    mode: 'new' | 'rotate',
    current: { payload: string; dedupe: string },
    random: ((size: number) => Buffer) | undefined,
): Plan {
    if (mode === 'rotate') {
        const rotated = rotateQueuePayloadKeys(current.payload, random)
        if (!rotated.ok) return rotated
        return {
            ok: true,
            values: [[PAYLOAD_KEYS, rotated.value]],
            notes: [rotated.note, `${DEDUPE_KEY} is not rotated: it stays as it is.`],
        }
    }
    const values: [string, string][] = []
    const notes: string[] = []
    if (current.payload.trim() === '') values.push([PAYLOAD_KEYS, newQueuePayloadKeys(random)])
    else notes.push(`${PAYLOAD_KEYS} is already set and kept (use --rotate to add a key).`)
    if (current.dedupe.trim() === '') values.push([DEDUPE_KEY, newQueueDedupeKey(random)])
    else notes.push(`${DEDUPE_KEY} is already set and kept (it is never rotated).`)
    if (values.length === 0) {
        return {
            ok: false,
            error: `${PAYLOAD_KEYS} and ${DEDUPE_KEY} are already set; use --rotate for ${PAYLOAD_KEYS}`,
        }
    }
    return { ok: true, values, notes }
}

export function runQueueKeys(input: QueueKeysInput): QueueKeysRun {
    let args
    try {
        args = parseKeyToolArgs(input.args, QUEUE_KEYS_USAGE)
    } catch (err) {
        return failed(err instanceof Error ? err.message : String(err))
    }

    if (args.write) {
        const fromShell = [PAYLOAD_KEYS, DEDUPE_KEY].filter((key) => input.shell[key] !== undefined)
        if (fromShell.length > 0) {
            return failed(
                `${fromShell.join(', ')} set in the shell, and the server reads it instead of ` +
                    `${input.envPath}; unset it, or run without --write`,
            )
        }
        if (args.mode === 'check') return failed(QUEUE_KEYS_USAGE)
        const mode = args.mode
        try {
            return updateFileAtomically(input.envPath, (content) => {
                const planned = plan(
                    mode,
                    {
                        payload: readEnvKey(content, PAYLOAD_KEYS),
                        dedupe: readEnvKey(content, DEDUPE_KEY),
                    },
                    input.random,
                )
                if (!planned.ok) {
                    return { content: null, result: failed(`${input.envPath}: ${planned.error}`) }
                }
                let next = content
                for (const [key, value] of planned.values) {
                    const written = setEnvKey(next, key, value)
                    if (!written.ok) {
                        return {
                            content: null,
                            result: failed(`${input.envPath}: ${written.error}`),
                        }
                    }
                    next = written.content
                }
                return {
                    content: next,
                    result: {
                        code: 0,
                        out: [
                            `${planned.values.map(([key]) => key).join(' and ')} written to ${input.envPath}.`,
                            ...planned.notes,
                            'Restart the backend to apply it.',
                        ],
                        err: [],
                    },
                }
            })
        } catch (err) {
            return failed(err instanceof Error ? err.message : String(err))
        }
    }

    const content = existsSync(input.envPath) ? readFileSync(input.envPath, 'utf8') : ''
    const currentOf = (key: string): { value: string; source: string } =>
        input.shell[key] !== undefined
            ? { value: input.shell[key], source: `${key} of the shell` }
            : { value: readEnvKey(content, key), source: `${key} in ${input.envPath}` }
    const payload = currentOf(PAYLOAD_KEYS)
    const dedupe = currentOf(DEDUPE_KEY)

    if (args.mode === 'check') {
        const checks = [
            [payload.source, checkQueuePayloadKeys(payload.value)],
            [dedupe.source, checkQueueDedupeKey(dedupe.value)],
        ] as const
        const problems = checks.flatMap(([source, checked]) =>
            checked.ok ? [] : [`${source}: ${checked.error}`],
        )
        if (problems.length > 0) return { code: 1, out: [], err: problems }
        return {
            code: 0,
            out: checks.map(([source, checked]) => `${source}: ${checked.ok ? checked.note : ''}`),
            err: [],
        }
    }

    const planned = plan(args.mode, { payload: payload.value, dedupe: dedupe.value }, input.random)
    if (!planned.ok) return failed(planned.error)
    return {
        code: 0,
        out: [
            'Set these values (they are secrets) in packages/backend/.env or the deployment secrets:',
            '',
            ...planned.values.map(([key, value]) => `${key}="${value}"`),
            '',
            ...planned.notes,
            'Or run with --write to save them to .env.',
        ],
        err: [],
    }
}
