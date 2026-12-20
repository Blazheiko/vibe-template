import sentryConfig from '#config/sentry.js'

// The configuration checks of the `sentry` module: an entry of the `config` slot of
// app/start/validate-runtime-config.ts. Returns every problem the server must not start with.
export function sentryModuleConfigCheck(): string[] {
    return sentryConfig.configError === null
        ? []
        : [`Invalid Sentry configuration: ${sentryConfig.configError}`]
}
