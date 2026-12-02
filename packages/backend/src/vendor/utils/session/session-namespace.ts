/**
 * Storage namespace of anonymous sessions stored in Redis: `session:anon_session:<id>`. Its own
 * module without config (feat-320), so the record decoder can import it.
 */
export const ANON_SESSION_NAMESPACE = 'anon_session'
