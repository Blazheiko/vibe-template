import type { ModulePorts } from '#app/ports/types.js'
import { pushPorts } from '#app/features/push-subscriptions/index.js'

// What the `push` module adds to the base (app/ports): the entry of the `ports` slot of
// app/ports/index.ts. A claim removes the account's subscriptions, a logout the record of the
// browser that signed out, and the notification center delivers through it.
export const pushModulePorts: ModulePorts = pushPorts
