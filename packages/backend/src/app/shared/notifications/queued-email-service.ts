import { type } from '@arktype/type'
import type { Type } from '@arktype/type'
import { Result } from 'better-result'

import { QueueJobError, type QueueJobOutcome } from '#vendor/queue/job.js'
import logger from '#vendor/utils/logger.js'
import { defineAppQueueJob, type AppQueueJob } from '#app/queue/define-queue-job.js'
import { enqueue } from '#app/queue/queue-service.js'
import {
    issueTokenLocked,
    type IssuedToken,
    type IssueTokenOptions,
    type TokenIssueSkip,
} from '#app/shared/auth/one-time-token.js'
import type { ITokenRepository } from '#app/shared/auth/token-repository.js'
import { OneTimeTokenRowId, type UserId } from '#app/shared/domain/ids.js'
import { internalMessage, type AppError, type AppResult } from '#app/shared/errors/errors.js'
import type { UserRow } from '#app/shared/user/user-repository.js'
import type { DbTransaction } from '#database/transaction.js'

import { emailService, type SendEmailInput } from './email-service.js'

// Every mail of the application goes through the job queue (documentation/backend/mail.md):
// a request enqueues, the worker sends and retries. Two kinds of job:
//
// - a token link (password reset, email verification, email linking, the OAuth link): the token
//   and its job are written in ONE transaction (`issueTokenWithEmail`); the job is sensitive (the
//   raw token and the address are encrypted at rest) and checks the token is still pending before
//   it sends, so a link retired or expired meanwhile is not mailed (`skipped_stale`);
// - a notice without a token (`email.notice`): the rendered mail, enqueued after its change
//   committed, sealed like the token mails; nothing is enqueued while the mail is off.
//
// Delivery is at least once: a crash after the SMTP server accepted the mail and before `done`
// sends it again, with the same link. Nothing promises exactly one mail.

/** The configuration error of the mail as an AppError (the answer of a request), or null. */
export function mailNotConfiguredError(): AppError | null {
    const reason = emailService.configurationError()
    return reason === null ? null : internalMessage(reason)
}

/**
 * Sends one mail from a job and maps the answer to the job's outcome: a throw of the transport
 * is retried (`transport_error`, without its text: an SMTP error can repeat the address); a
 * configuration error is `dead` at once (`mail_not_configured`), as is a mail the service
 * refuses as invalid (`invalid_message`): a retry would only spend the attempts.
 */
export async function sendQueuedEmail(input: SendEmailInput): Promise<QueueJobOutcome> {
    let sent: Awaited<ReturnType<typeof emailService.send>>
    try {
        sent = await emailService.send(input)
    } catch {
        throw new QueueJobError('transport_error')
    }
    if (Result.isError(sent)) {
        // send() answers its configuration check with an Internal error and every refusal of the
        // input (subject, content, recipient, sender) with a BadRequest.
        const code = sent.error._tag === 'Internal' ? 'mail_not_configured' : 'invalid_message'
        return { outcome: 'fail', retry: false, code }
    }
    return undefined
}

// --- token links -------------------------------------------------------------------------------

/** The payload of a token link mail: the token's row, its raw secret, the address, render data. */
export interface TokenLinkEmailPayload<D> {
    tokenId: string
    rawToken: string
    to: string
    data: D
}

/** What a token link mail renders to. */
export interface RenderedMail {
    subject: string
    text: string
    html: string
}

/**
 * A mail job of a token link (`sensitive`). The handler sends only while the token is pending
 * (`isPendingById`); otherwise the job is done with the note `skipped_stale` and no mail.
 */
export function defineTokenLinkEmailJob<D>(definition: {
    name: string
    repository: Pick<ITokenRepository<unknown, never>, 'isPendingById'>
    /** The schema of the render data. */
    data: Type<D>
    render: (rawToken: string, data: D) => RenderedMail
}): AppQueueJob<TokenLinkEmailPayload<D>> {
    // ArkType cannot infer a generic property schema: the shape below is TokenLinkEmailPayload<D>.
    // eslint-disable-next-line local/no-brand-cast -- a generic `data: Type<D>` inside type({...})
    const payload = type({
        tokenId: 'string',
        rawToken: 'string',
        to: 'string',
        data: definition.data,
    }) as unknown as Type<TokenLinkEmailPayload<D>>
    return defineAppQueueJob<TokenLinkEmailPayload<D>>({
        name: definition.name,
        payload,
        sensitive: true,
        timeout: '1m',
        async handle(job) {
            const pending = await definition.repository.isPendingById(
                OneTimeTokenRowId.of(job.tokenId),
            )
            if (!pending) return { outcome: 'done', note: 'skipped_stale' }
            const content = definition.render(job.rawToken, job.data)
            return await sendQueuedEmail({ to: job.to, ...content })
        },
    })
}

/**
 * `issueTokenLocked` whose mail is enqueued in the token's transaction. The mail configuration is
 * checked first, before the user's row is locked: with the mail off nothing is locked or issued
 * and the configuration error is the answer. `mail` says where the mail goes and what it renders
 * from the locked row; `inTransaction` adds more to the same transaction (the parent job's
 * `done`). Any failure on the way rolls the token and its job back together.
 */
export async function issueTokenWithEmail<
    TRow extends { id: bigint },
    TInsert extends { userId: UserId },
    D,
    TSkip extends TokenIssueSkip = never,
>(
    repository: ITokenRepository<TRow, TInsert>,
    job: AppQueueJob<TokenLinkEmailPayload<D>>,
    options: Omit<IssueTokenOptions<TRow, TInsert, TSkip>, 'afterIssue'> & {
        mail: (user: UserRow) => { to: string; data: D }
        inTransaction?: (tx: DbTransaction) => Promise<AppResult<void>>
    },
): Promise<AppResult<IssuedToken | TSkip>> {
    const notConfigured = mailNotConfiguredError()
    if (notConfigured !== null) return Result.err(notConfigured)

    const { mail, inTransaction, ...issue } = options
    return await issueTokenLocked<TRow, TInsert, TSkip>(repository, {
        ...issue,
        afterIssue: async (tx, issued) => {
            const { to, data } = mail(issued.user)
            await enqueue(
                job,
                { tokenId: String(issued.token.id), rawToken: issued.rawToken, to, data },
                { tx },
            )
            return inTransaction === undefined ? Result.ok(undefined) : await inTransaction(tx)
        },
    })
}

// --- notices -----------------------------------------------------------------------------------

const noticePayload = type({
    to: 'string',
    subject: 'string',
    text: 'string',
    html: 'string',
})

/**
 * A notice without a token (a password reset done, a second factor changed, a sign-in method
 * added, a new sign-in): the rendered mail. Sensitive: it holds the address and, for a new
 * sign-in, the IP and the browser, so it is sealed at rest and cleared once done or dead.
 */
export const emailNoticeJob = defineAppQueueJob({
    name: 'email.notice',
    payload: noticePayload,
    sensitive: true,
    timeout: '1m',
    handle: (mail) => sendQueuedEmail(mail),
})

export type EnqueueNoticeResult = 'enqueued' | 'duplicate' | 'mail_off'

/**
 * Enqueues a notice after the change it tells about committed (or in `tx`). With the mail not
 * configured nothing is enqueued and one line is logged: the action that sends the notice goes on
 * as before. `dedupeKey`: one open notice per key (the same sign-in announced twice). A failed
 * insert throws; the callers log it and do not fail their action.
 */
export async function enqueueEmailNotice(
    mail: { to: string; subject: string; text: string; html: string },
    options: { dedupeKey?: string; tx?: DbTransaction; userId?: UserId } = {},
): Promise<EnqueueNoticeResult> {
    if (!emailService.isConfigured()) {
        logger.info(
            {
                subject: mail.subject,
                ...(options.userId === undefined ? {} : { userId: String(options.userId) }),
            },
            'Mail not configured: notice not enqueued',
        )
        return 'mail_off'
    }
    const result = await enqueue(
        emailNoticeJob,
        { to: mail.to, subject: mail.subject, text: mail.text, html: mail.html },
        {
            ...(options.tx === undefined ? {} : { tx: options.tx }),
            ...(options.dedupeKey === undefined ? {} : { dedupeKey: options.dedupeKey }),
        },
    )
    return result.enqueued ? 'enqueued' : 'duplicate'
}
