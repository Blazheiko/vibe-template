import type { Seconds } from 'shared/brand'
import sessionConfig from '#config/session.js'
import { ANON_SESSION_NAMESPACE } from '#vendor/utils/session/session-namespace.js'

export { ANON_SESSION_NAMESPACE }

/**
 * Lifetime in seconds of a stored session, for its Redis record and its cookie alike:
 * anonymous sessions (they hold data, e.g. OAuth state) expire like the cookie-held ones,
 * signed-in sessions keep the full age.
 */
export const storedSessionTtl = (userToken: string): Seconds =>
    userToken === ANON_SESSION_NAMESPACE ? sessionConfig.anonAgeSeconds : sessionConfig.ageSeconds
