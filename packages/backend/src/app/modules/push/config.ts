import pushConfig from '#config/push.js'

// The configuration checks of the `push` module: the entry of the `config` slot of
// app/start/validate-runtime-config.ts. Throws on a configuration the server must not start with.
export function pushModuleConfigCheck(): void {
    if (pushConfig.configError !== null) {
        throw new Error(`Invalid push configuration: ${pushConfig.configError}`)
    }
}
