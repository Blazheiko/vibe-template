import { createEnvReader } from '#vendor/utils/env/env-reader.js'
import { declareEnv } from '#vendor/utils/env/env-semantics.js'

// The empty-value semantics of each variable (vendor/utils/env/env-semantics.ts). Push is on when
// both keys are set, off when neither is; one key alone is a config error. VAPID_SUBJECT has a
// default, so it does not switch push on.
export const PUSH_ENV_SPEC = declareEnv({
    VAPID_PUBLIC_KEY: 'disable',
    VAPID_PRIVATE_KEY: 'disable',
    VAPID_SUBJECT: 'default',
    PUSH_ALLOWED_ENDPOINT_HOSTS: 'default',
    PUSH_MAX_SUBSCRIPTIONS_PER_USER: 'default',
})

// The push services browsers subscribe with. An entry is an exact host; an entry that starts with
// a dot matches any subdomain on a DNS label boundary (`.notify.windows.com` matches
// `wns2-par02p.notify.windows.com`, not `evilnotify.windows.com`).
export const DEFAULT_ALLOWED_ENDPOINT_HOSTS: readonly string[] = [
    'fcm.googleapis.com',
    'updates.push.services.mozilla.com',
    '.notify.windows.com',
    'web.push.apple.com',
]

/** VAPID_SUBJECT when it is empty or not set. */
export const DEFAULT_VAPID_SUBJECT = 'mailto:admin@vibe-template.example'

const HOST_ENTRY_RE = /^\.?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/

function readAllowedHosts(raw: string | undefined): {
    hosts: readonly string[]
    error: string | null
} {
    if (raw === undefined || raw.trim() === '') {
        return { hosts: DEFAULT_ALLOWED_ENDPOINT_HOSTS, error: null }
    }

    const hosts = raw
        .split(',')
        .map((entry) => entry.trim().toLowerCase())
        .filter((entry) => entry.length > 0)
    const invalid = hosts.filter((entry) => !HOST_ENTRY_RE.test(entry))
    if (hosts.length === 0 || invalid.length > 0) {
        return {
            hosts: DEFAULT_ALLOWED_ENDPOINT_HOSTS,
            error: `PUSH_ALLOWED_ENDPOINT_HOSTS must be a comma-separated list of host names or .domain suffixes${invalid.length > 0 ? `; not a host: ${invalid.join(', ')}` : ''}`,
        }
    }
    return { hosts, error: null }
}

export interface PushConfig {
    readonly vapidPublicKey: string
    readonly vapidPrivateKey: string
    readonly vapidSubject: string
    readonly allowedEndpointHosts: readonly string[]
    readonly maxSubscriptionsPerUser: number
    /** Every unreadable PUSH_* value, or `null`; `validateRuntimeConfig` throws on it. */
    readonly configError: string | null
}

export function readPushConfig(env: NodeJS.ProcessEnv = process.env): PushConfig {
    const reader = createEnvReader(env, PUSH_ENV_SPEC)
    const allowed = readAllowedHosts(reader.optional('PUSH_ALLOWED_ENDPOINT_HOSTS'))
    reader.report(allowed.error)
    const maxSubscriptionsPerUser = reader.int('PUSH_MAX_SUBSCRIPTIONS_PER_USER', 20, { min: 1 })
    const vapid = reader.group('VAPID', ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY'])

    return Object.freeze({
        vapidPublicKey: vapid ? reader.string('VAPID_PUBLIC_KEY', '') : '',
        vapidPrivateKey: vapid ? reader.string('VAPID_PRIVATE_KEY', '') : '',
        vapidSubject: reader.string('VAPID_SUBJECT', DEFAULT_VAPID_SUBJECT),
        allowedEndpointHosts: allowed.hosts,
        maxSubscriptionsPerUser,
        configError: reader.error,
    })
}

const config = readPushConfig()

export default config
