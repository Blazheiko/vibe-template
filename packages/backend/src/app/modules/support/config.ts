import supportConfig from '#config/support.js'

// The configuration checks of the `support` module: the entry of the `config` slot of
// app/start/validate-runtime-config.ts. Throws on a configuration the server must not start with.
export function supportModuleConfigCheck(): void {
    if (supportConfig.configError !== null) {
        throw new Error(`Invalid Support AI configuration: ${supportConfig.configError}`)
    }
}
