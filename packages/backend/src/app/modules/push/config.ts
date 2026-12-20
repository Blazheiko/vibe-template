import pushConfig from '#config/push.js'

// The configuration checks of the `push` module: an entry of the `config` slot of
// app/start/validate-runtime-config.ts. Returns every problem the server must not start with.
export function pushModuleConfigCheck(): string[] {
    return pushConfig.configError === null
        ? []
        : [`Invalid push configuration: ${pushConfig.configError}`]
}
