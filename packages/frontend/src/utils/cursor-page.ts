import { ErrorReason } from 'shared/errors'
import type { ApiResponse } from './api-error'
import { getErrorReason } from './response-normalizer'

/**
 * Whether a list answered that the cursor it was sent is not one it reads (an old format after a
 * release, a cursor of another list): the caller drops its pages and reads the first one again.
 */
export const isInvalidCursor = (response: ApiResponse<unknown>): boolean =>
    getErrorReason(response.data) === ErrorReason.query.invalidCursor
