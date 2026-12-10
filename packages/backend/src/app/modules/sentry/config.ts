import sentryConfig from '#config/sentry.js'

// The configuration checks of the `sentry` module: the entry of the `config` slot of
// app/start/validate-runtime-config.ts. Throws on a configuration the server must not start with.
export function sentryModuleConfigCheck(): void {
    if (sentryConfig.configError !== null) {
        throw new Error(`Invalid Sentry configuration: ${sentryConfig.configError}`)
    }
}
