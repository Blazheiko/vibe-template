import { emailLinkVerifications } from '#database/schema.js'
import type { InferInsertModel, InferSelectModel } from 'drizzle-orm'
import type { ExpiredRowsRepository } from './expired-rows-repository.js'
import { createTokenRepository, type ITokenRepository } from './token-repository.js'

export type EmailLinkVerificationRow = InferSelectModel<typeof emailLinkVerifications>
export type EmailLinkVerificationInsert = InferInsertModel<typeof emailLinkVerifications>

export type IEmailLinkVerificationRepository = ITokenRepository<
    EmailLinkVerificationRow,
    EmailLinkVerificationInsert
> &
    ExpiredRowsRepository

export const emailLinkVerificationRepository: IEmailLinkVerificationRepository =
    createTokenRepository(emailLinkVerifications, 'Failed to create email link verification')
