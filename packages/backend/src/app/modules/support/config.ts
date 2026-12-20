import supportConfig from '#config/support.js'

// The configuration checks of the `support` module: an entry of the `config` slot of
// app/start/validate-runtime-config.ts. Returns every problem the server must not start with.
export function supportModuleConfigCheck(): string[] {
    return supportConfig.configError === null
        ? []
        : [`Invalid Support AI configuration: ${supportConfig.configError}`]
}
