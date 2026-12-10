import type {
    ModulePorts,
    ModuleTokenRepository,
    NotificationChannel,
    SignInMethodSource,
} from './types.js'
// @module-imports
import { oauthModulePorts } from '#app/modules/oauth/ports.js'
import { pushPorts } from '#app/features/push-subscriptions/index.js'

export type * from './types.js'

// The ports a module fills (types.ts): one entry per module at the `ports` slot, through the
// module's ports.ts, and its import under `@module-imports` (documentation/backend/modules.md).
// The base reads them through the functions below; with no entry, the base behaviour.
export const modulePorts: readonly ModulePorts[] = [
    // @module-slot ports
    oauthModulePorts,
    pushPorts,
]

/** The one-time token tables of the modules. */
export const moduleTokenRepositories = (): readonly ModuleTokenRepository[] =>
    modulePorts.flatMap((ports) => ports.tokenRepositories?.() ?? [])

/** The sources of linked sign-in methods. */
export const signInMethodSources = (): readonly SignInMethodSource[] =>
    modulePorts.flatMap((ports) => (ports.signInMethods === undefined ? [] : [ports.signInMethods]))

/** The delivery channels of the notification center. */
export const notificationChannels = (): readonly NotificationChannel[] =>
    modulePorts.flatMap((ports) =>
        ports.notificationChannel === undefined ? [] : [ports.notificationChannel],
    )
