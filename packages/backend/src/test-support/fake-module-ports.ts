import type {
    ModulePorts,
    ModuleTokenRepository,
    NotificationChannel,
    SignInMethodSource,
} from '#app/ports/index.js'

// The ports of two modules standing for oauth and push (app/ports), built on the mocks of a unit
// test: a base test of the claim, the logout or the notifications sees the same calls whether or
// not the real modules are installed. The real entries are proved on PostgreSQL by the tests of the modules.

type Mock = (...args: never[]) => unknown

/** The mocks a fake module calls; a port whose mock is not given is left out. */
export interface ClaimRepositoryMocks {
    oauthAccountRepository?: { deleteByUserId: Mock }
    oauthLinkVerificationRepository?: { invalidatePendingByUserId: Mock }
    pushSubscriptionRepository?: { deleteByUserId: Mock }
    /** The push record of the browser that signed out: (userId, endpoint). */
    deletePushRecord?: Mock
    /** A delivery of the notification center: (userId, message, { skipIfOnline? }). */
    sendPush?: Mock
}

/** The exports of app/ports/index.ts a fake answers. */
export interface FakePortsModule {
    modulePorts: ModulePorts[]
    moduleTokenRepositories: () => readonly ModuleTokenRepository[]
    signInMethodSources: () => readonly SignInMethodSource[]
    notificationChannels: () => readonly NotificationChannel[]
}

/** What `vi.mock('#app/ports/index.js', …)` answers: the module's exports over the fake ports. */
export function fakeModulePorts(mocks: ClaimRepositoryMocks): FakePortsModule {
    const call = (fn: Mock, ...args: unknown[]): unknown =>
        (fn as (...a: unknown[]) => unknown)(...args)
    const { oauthAccountRepository, oauthLinkVerificationRepository } = mocks
    const { pushSubscriptionRepository, deletePushRecord, sendPush } = mocks
    const oauth: ModulePorts = {
        ...(oauthAccountRepository === undefined
            ? {}
            : {
                  claimCleanup: async (userId, tx) => ({
                      oauthRemoved: (await call(
                          oauthAccountRepository.deleteByUserId,
                          userId,
                          tx,
                      )) as string[],
                  }),
              }),
        ...(oauthLinkVerificationRepository === undefined
            ? {}
            : { tokenRepositories: () => [oauthLinkVerificationRepository as never] }),
    }
    const push: ModulePorts = {
        ...(pushSubscriptionRepository === undefined
            ? {}
            : {
                  claimCleanup: async (userId, tx) => ({
                      pushSubscriptionsRemoved: (await call(
                          pushSubscriptionRepository.deleteByUserId,
                          userId,
                          tx,
                      )) as number,
                  }),
              }),
        ...(deletePushRecord === undefined
            ? {}
            : {
                  afterLogout: async (userId, { pushEndpoint }) => {
                      if (pushEndpoint !== undefined) {
                          await call(deletePushRecord, userId, pushEndpoint)
                      }
                  },
              }),
        ...(sendPush === undefined
            ? {}
            : {
                  notificationChannel: {
                      preference: 'push' as const,
                      // The options as the push sender takes them (push-ports-service.ts).
                      send: async (userId, message, { skipIfOnline }) => {
                          await call(
                              sendPush,
                              userId,
                              message,
                              skipIfOnline ? { skipIfOnline: true } : {},
                          )
                      },
                  },
              }),
    }
    const modulePorts: ModulePorts[] = [oauth, push]
    return {
        modulePorts,
        moduleTokenRepositories: () => modulePorts.flatMap((p) => p.tokenRepositories?.() ?? []),
        signInMethodSources: () => [],
        notificationChannels: () =>
            modulePorts.flatMap((p) =>
                p.notificationChannel === undefined ? [] : [p.notificationChannel],
            ),
    }
}
