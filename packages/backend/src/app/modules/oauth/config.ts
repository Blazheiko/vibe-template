import oauthConfig from '#config/oauth.js'

// The configuration checks of the `oauth` module: an entry of the `config` slot of
// app/start/validate-runtime-config.ts. Returns every problem the server must not start with.
export function oauthModuleConfigCheck(): string[] {
    return oauthConfig.configError === null
        ? []
        : [`Invalid OAuth configuration: ${oauthConfig.configError}`]
}
