import type { Milliseconds } from 'shared/brand'

// The shape of a shared (Redis) limit of the registry, config/throttle-policies.ts. Its own file
// so a policy can live apart from the registry (config/ws-upgrade-throttle.ts) without loading it.

export interface ThrottlePolicy {
    /** Part of the Redis key: auth:throttle:<scope>:<key>. */
    readonly scope: string
    /** What the caller passes as key; for docs and review. */
    readonly keyBy: 'ip' | 'email' | 'phone' | 'identifier' | 'user'
    readonly algorithm: 'fixed-window' | 'sliding-log'
    /** 0 disables the policy, allowed only when `disableable` is true. */
    readonly limit: number
    /** The only window unit in the registry. */
    readonly windowMs: Milliseconds
    readonly disableable?: boolean
    /** reject: fail the request; skip: rely on the local level that already ran. */
    readonly onRedisError: 'reject' | 'skip'
    /** Reset the counter after a successful operation. */
    readonly resetOnSuccess?: boolean
}
