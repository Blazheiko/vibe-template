/**
 * Whether `GET /<prefix>/doc/routes` (the route map for the API playground) exists. One rule for
 * the start check (validate-runtime-config), the registration and the handler, so a flag that is
 * on never leaves the route missing in silence:
 * - `enabled`: `DOC_PAGE=true`, `APP_ENV` explicitly one of DOC_ROUTES_ENVS, not production-like;
 * - `disabled`: `DOC_PAGE` unset or false, in any environment;
 * - `refuse`: `DOC_PAGE=true` anywhere else (production-like, `APP_ENV` missing, empty or
 *   another name such as `staging` or `test`): the start fails.
 *
 * Only the explicit `APP_ENV` counts: `NODE_ENV=development` without it does not open the map.
 */
export type DocRoutesPolicy = 'enabled' | 'disabled' | 'refuse'

/** The `APP_ENV` values (trimmed, any case) under which `DOC_PAGE=true` opens the route. */
export const DOC_ROUTES_ENVS: ReadonlySet<string> = new Set(['local', 'development', 'dev'])

export interface DocRoutesConfig {
    readonly docPage: boolean
    readonly isProductionLike: boolean
}

export function docRoutesPolicy(
    appEnv: string | undefined,
    config: DocRoutesConfig,
): DocRoutesPolicy {
    if (!config.docPage) return 'disabled'
    if (config.isProductionLike) return 'refuse'
    return DOC_ROUTES_ENVS.has((appEnv ?? '').trim().toLowerCase()) ? 'enabled' : 'refuse'
}

/** Why the start is refused; for the `refuse` outcome only. */
export function docRoutesRefusalMessage(
    appEnv: string | undefined,
    config: DocRoutesConfig,
): string {
    const where = config.isProductionLike
        ? 'a production-like environment'
        : appEnv === undefined
          ? 'an environment without APP_ENV'
          : `APP_ENV=${JSON.stringify(appEnv)}`
    return (
        `DOC_PAGE=true is not allowed in ${where}: the routes doc (/doc/routes) is served only ` +
        `with APP_ENV=${[...DOC_ROUTES_ENVS].join('|')} and never in production-like environments; ` +
        'remove DOC_PAGE or set it to false'
    )
}
