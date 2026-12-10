import type { ModulePorts } from '#app/ports/types.js'
import { oauthPorts } from '#app/features/oauth/index.js'

// What the `oauth` module adds to the base (app/ports): the entry of the `ports` slot of
// app/ports/index.ts. Its links are ways into an account, a claim removes them with their pending
// link verifications, a sign-in that decided a link writes it on its MFA second step.
export const oauthModulePorts: ModulePorts = oauthPorts
