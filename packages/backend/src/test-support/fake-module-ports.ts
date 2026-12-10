import type {
    ModulePorts,
    ModuleTokenRepository,
    NotificationChannel,
    SignInMethodSource,
} from '#app/ports/index.js'

// The ports of two modules standing for oauth and push (app/ports), built on the repository mocks
// of a unit test: a base test of the claim sees the same calls whether or not the real modules are
// installed. The real entries are proved on PostgreSQL by the tests of the modules.

type Mock = (...args: never[]) => unknown

export interface ClaimRepositoryMocks {
    oauthAccountRepository: { deleteByUserId: Mock }
    oauthLinkVerificationRepository: { invalidatePendingByUserId: Mock }
    pushSubscriptionRepository: { deleteByUserId: Mock }
}

/** What `vi.mock('#app/ports/index.js', …)` answers: the module's exports over the fake ports. */
/** The exports of app/ports/index.ts a fake answers. */
export interface FakePortsModule {
    modulePorts: ModulePorts[]
    moduleTokenRepositories: () => readonly ModuleTokenRepository[]
    signInMethodSources: () => readonly SignInMethodSource[]
    notificationChannels: () => readonly NotificationChannel[]
}

export function fakeModulePorts(mocks: ClaimRepositoryMocks): FakePortsModule {
    const call = (fn: Mock, ...args: unknown[]): unknown =>
        (fn as (...a: unknown[]) => unknown)(...args)
    const modulePorts: ModulePorts[] = [
        {
            claimCleanup: async (userId, tx) => ({
                oauthRemoved: (await call(
                    mocks.oauthAccountRepository.deleteByUserId,
                    userId,
                    tx,
                )) as string[],
            }),
            tokenRepositories: () => [mocks.oauthLinkVerificationRepository as never],
        },
        {
            claimCleanup: async (userId, tx) => ({
                pushSubscriptionsRemoved: (await call(
                    mocks.pushSubscriptionRepository.deleteByUserId,
                    userId,
                    tx,
                )) as number,
            }),
        },
    ]
    return {
        modulePorts,
        moduleTokenRepositories: () => modulePorts.flatMap((p) => p.tokenRepositories?.() ?? []),
        signInMethodSources: () => [],
        notificationChannels: () => [],
    }
}
