import { Result } from 'better-result'
import type { NormalizedEmail } from '#app/shared/domain/email.js'
import type { SessionToken } from '#app/shared/domain/secrets.js'
import { uid } from '../../../test-support/ids.js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type * as SharedProduct from 'shared/product'

// feat-069 (G1): the three auth mails — password reset, email verification and email linking —
// are frozen as files before they are moved into one shared template module (H3). The
// refactor must not change a character of subject, text or html: the files in `__snapshots__/`
// are the expectation, and they are reviewed as HTML, not as a diff of a template literal.
//
// The token in the link is random, so it is replaced by a placeholder; everything else is the
// bytes the user would receive. The second user has a name with markup in it, which pins the
// escaping.

const userRepositoryMock = {
    findById: vi.fn(),
    findByEmail: vi.fn(),
    update: vi.fn(),
    lockById: vi.fn(),
}
const passwordResetRepositoryMock = {
    create: vi.fn(),
    findByTokenHash: vi.fn(),
    invalidatePendingByUserId: vi.fn(),
    markUsed: vi.fn(),
    burn: vi.fn(),
    isPendingById: vi.fn(),
}
const emailVerificationRepositoryMock = {
    create: vi.fn(),
    findByTokenHash: vi.fn(),
    invalidatePendingByUserId: vi.fn(),
    markUsed: vi.fn(),
    burn: vi.fn(),
    isPendingById: vi.fn(),
}
const emailLinkVerificationRepositoryMock = {
    create: vi.fn(),
    findByTokenHash: vi.fn(),
    invalidatePendingByUserId: vi.fn(),
    markUsed: vi.fn(),
    burn: vi.fn(),
    isPendingById: vi.fn(),
}
const emailServiceMock = {
    send: vi.fn(),
    isConfigured: vi.fn(() => true),
    configurationError: vi.fn((): string | null => null),
}

vi.mock('#app/shared/user/user-repository.js', () => ({
    userRepository: userRepositoryMock,
}))
vi.mock('#app/shared/auth/password-reset-repository.js', () => ({
    passwordResetRepository: passwordResetRepositoryMock,
}))
vi.mock('#app/shared/auth/sms-auth-challenge-repository.js', () => ({
    smsAuthChallengeRepository: {},
}))
vi.mock('#app/shared/auth/email-verification-repository.js', () => ({
    emailVerificationRepository: emailVerificationRepositoryMock,
}))
vi.mock('#app/shared/auth/email-link-verification-repository.js', () => ({
    emailLinkVerificationRepository: emailLinkVerificationRepositoryMock,
}))
vi.mock('#app/features/oauth/oauth-link-verification-repository.js', () => ({
    oauthLinkVerificationRepository: {},
}))
vi.mock('#app/features/oauth/oauth-account-repository.js', () => ({
    oauthAccountRepository: {},
}))
vi.mock('#database/transaction.js', () => ({
    withTransaction: <T>(work: (tx: unknown) => Promise<T>): Promise<T> => work({}),
}))
vi.mock('#app/shared/notifications/email-service.js', () => ({ emailService: emailServiceMock }))
// The mail is enqueued with its token and rendered by the job: the inline queue runs the job at
// once, so the bytes the worker would send reach the mocked emailService.
vi.mock('#app/queue/queue-service.js', async () =>
    (await import('../../../test-support/inline-queue.js')).inlineQueueModule(),
)
vi.mock('#app/shared/auth/auth-throttle-service.js', () => ({
    consumeAuthThrottle: vi.fn(),
    resetAuthThrottle: vi.fn(),
}))
vi.mock('#vendor/utils/session/redis-session-storage.js', () => ({
    destroyAllSessions: vi.fn(() => Promise.resolve({ deleted: 0, complete: true })),
}))
vi.mock('#app/shared/auth/sms-verification-provider.js', () => ({
    smsVerificationProvider: { issueVerificationCode: vi.fn() },
}))
vi.mock('metautil', async (importOriginal) => ({
    // The real duration parser: queue job types are defined when their modules load.
    ...(await importOriginal<object>()),
    hashPassword: vi.fn(),
}))
vi.mock('#logger', () => ({ default: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }))

const originalEnv = { ...process.env }

afterEach(() => {
    vi.resetModules()
    vi.resetAllMocks()
    for (const key of Object.keys(process.env)) {
        if (!(key in originalEnv)) delete process.env[key]
    }
    Object.assign(process.env, originalEnv)
})

/**
 * The reset mail as the worker makes it: passwordResetRequestJob for the address of user 7 (the
 * lookup answers the row `arrange` locks), its mail job run by the inline queue.
 */
async function runResetRequest(): Promise<ReturnType<typeof Result.ok>> {
    userRepositoryMock.findByEmail.mockImplementation(() => userRepositoryMock.lockById())
    const { passwordResetRequestJob } = await import('./password-reset-service.js')
    await passwordResetRequestJob.handle(
        { email: 'jane@example.com' },
        {
            id: '1',
            attempt: 1,
            maxAttempts: 5,
            signal: new AbortController().signal,
            logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
            completeIn: () => Promise.resolve({ ok: true }),
            extend: () => Promise.resolve(true),
        },
    )
    return Result.ok(undefined)
}

const USERS = [
    { slug: 'plain', name: 'Jane Doe' },
    // No closing tag: a name with a slash is not quoted at all, and this one is
    // here to pin the escaping.
    { slug: 'markup', name: `<b>"Jane" & 'Co'` },
    { slug: 'blank', name: '   ' },
] as const

interface SentMail {
    to: string
    subject: string
    text: string
    html: string
}

function render(mail: SentMail): string {
    const mask = (value: string): string => value.replaceAll(/token=[\w-]+/g, 'token=<TOKEN>')
    return [
        `to: ${mail.to}`,
        `subject: ${mail.subject}`,
        '--- text ---',
        mask(mail.text),
        '--- html ---',
        mask(mail.html),
        '',
    ].join('\n')
}

function sentMail(): SentMail {
    expect(emailServiceMock.send).toHaveBeenCalledTimes(1)
    return emailServiceMock.send.mock.calls[0]![0] as SentMail
}

function configure(): void {
    process.env['FRONTEND_URL'] = 'https://app.example.com'
    process.env['APP_URL'] = 'https://app.example.com'
    process.env['APP_KEY'] = 'a'.repeat(32)
}

const SESSION = 'session-7' as SessionToken

function arrange(name: string, over: Record<string, unknown> = {}): void {
    // The token is issued on the locked user row.
    userRepositoryMock.lockById.mockResolvedValue({
        id: 7n,
        name,
        email: 'jane@example.com',
        emailVerifiedAt: null,
        sessionToken: SESSION,
        ...over,
    })
    for (const repo of [
        passwordResetRepositoryMock,
        emailVerificationRepositoryMock,
        emailLinkVerificationRepositoryMock,
    ]) {
        repo.invalidatePendingByUserId.mockResolvedValue(undefined)
        repo.create.mockResolvedValue({ id: 1n })
        repo.isPendingById.mockResolvedValue(true)
    }
    emailServiceMock.isConfigured.mockReturnValue(true)
    emailServiceMock.configurationError.mockReturnValue(null)
    emailServiceMock.send.mockResolvedValue(Result.ok(undefined))
}

describe.each(USERS)('auth mails for a user named $slug', ({ slug, name }) => {
    it('password reset', async () => {
        // The reset mail greets by name only an account whose address is confirmed.
        arrange(name, { emailVerifiedAt: new Date('2026-01-01T00:00:00Z') })
        configure()
        const result = await runResetRequest()
        expect(Result.isOk(result)).toBe(true)
        await expect(render(sentMail())).toMatchFileSnapshot(
            `./__snapshots__/password-reset.${slug}.txt`,
        )
    })

    it('email verification', async () => {
        arrange(name)
        configure()
        const { emailVerificationService } = await import('./email-verification-service.js')
        const result = await emailVerificationService.sendVerificationEmail(uid(7))
        expect(Result.isOk(result)).toBe(true)
        await expect(render(sentMail())).toMatchFileSnapshot(
            `./__snapshots__/email-verification.${slug}.txt`,
        )
    })

    it('email linking', async () => {
        // A link adds an address to an account that has none (a phone-only account).
        arrange(name, { email: null })
        configure()
        const { emailVerificationService } = await import('./email-verification-service.js')
        const result = await emailVerificationService.sendLinkVerificationEmail(
            uid(7),
            'new@example.com' as NormalizedEmail,
            SESSION,
        )
        expect(Result.isOk(result)).toBe(true)
        await expect(render(sentMail())).toMatchFileSnapshot(
            `./__snapshots__/email-link.${slug}.txt`,
        )
    })
})

// feat-203 (security review 2026-11-12, L-1): a mail to an address nobody has confirmed greets
// nobody by name. The name was typed by whoever asked for the mail, and that need not be the
// owner of the mailbox: "your account is locked, sign in at ..." arrived in a mail the product
// signed.
describe('a name is not mailed to an address that is not confirmed', () => {
    const HOSTILE = 'Your account is locked. Call 555 0100 and say your password'
    const expectNoName = (): void => {
        const mail = sentMail()
        expect(mail.text.startsWith('Hello.')).toBe(true)
        expect(mail.text).not.toContain('locked')
        expect(mail.html).not.toContain('locked')
    }

    it('email verification', async () => {
        arrange(HOSTILE)
        configure()
        const { emailVerificationService } = await import('./email-verification-service.js')

        await emailVerificationService.sendVerificationEmail(uid(7))

        expectNoName()
    })

    it('email linking', async () => {
        arrange(HOSTILE, { email: null })
        configure()
        const { emailVerificationService } = await import('./email-verification-service.js')

        await emailVerificationService.sendLinkVerificationEmail(
            uid(7),
            'new@example.com' as NormalizedEmail,
            SESSION,
        )

        expectNoName()
    })

    it('password reset of an account whose address is not confirmed', async () => {
        arrange(HOSTILE)
        configure()

        await runResetRequest()

        expectNoName()
    })

    it('password reset of a confirmed account still greets its owner', async () => {
        arrange('Jane Doe', { emailVerifiedAt: new Date('2026-01-01T00:00:00Z') })
        configure()

        await runResetRequest()

        expect(sentMail().text.startsWith('Hello, Jane Doe.')).toBe(true)
    })
})

// The product name comes from shared/product only. With another name every mail
// carries it in the HTML (escaped) and no trace of the template's own anywhere.
describe('auth mails with another product name', () => {
    const NAME = `Acme <Notes> & Co`
    const send = {
        'password reset': async () => {
            return runResetRequest()
        },
        'email verification': async () => {
            const { emailVerificationService } = await import('./email-verification-service.js')
            return emailVerificationService.sendVerificationEmail(uid(7))
        },
        'email linking': async () => {
            const { emailVerificationService } = await import('./email-verification-service.js')
            return emailVerificationService.sendLinkVerificationEmail(
                uid(7),
                'new@example.com' as NormalizedEmail,
                SESSION,
            )
        },
    }

    afterEach(() => {
        vi.doUnmock('shared/product')
    })

    it.each(Object.keys(send) as (keyof typeof send)[])('%s', async (kind) => {
        vi.doMock('shared/product', async (importOriginal) => {
            const actual = await importOriginal<typeof SharedProduct>()
            return { PRODUCT: { ...actual.PRODUCT, name: NAME } }
        })
        arrange('Jane Doe', kind === 'email linking' ? { email: null } : {})
        configure()
        expect(Result.isOk(await send[kind]())).toBe(true)
        const mail = sentMail()
        expect(mail.html).toContain('Acme &lt;Notes&gt; &amp; Co')
        expect(mail.html).not.toContain(NAME)
        expect(render(mail)).not.toMatch(/vibe/i)
    })
})
