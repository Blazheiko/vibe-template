import { ErrorCodeValues, isErrorReason, type ErrorCode } from 'shared/errors'

import { getErrorCode, getErrorReason } from '@/utils/response-normalizer'

/** The i18n key of an error answer's text, most specific first. */
export type ErrorTextKey = `errors.reason.${string}` | `errors.code.${ErrorCode}` | 'errors.generic'

const isErrorCode = (value: unknown): value is ErrorCode =>
    typeof value === 'string' && (ErrorCodeValues as readonly string[]).includes(value)

/**
 * The text key of an error answer (`{ code, reason }`, HTTP body or WS envelope): the reason's
 * own text when the reason is in the catalog, else the text of its ErrorCode, else the generic
 * one. A reason or code this build does not know (a newer backend) falls back, never throws.
 * `fallbackCode` is the code the transport already knows (base-api's normalized error).
 */
export function errorTextKey(value: unknown, fallbackCode?: ErrorCode): ErrorTextKey {
    // A bare WS envelope has no `status: 'error'`, so getErrorReason does not read it.
    const reason =
        getErrorReason(value) ??
        (typeof value === 'object' && value !== null && 'reason' in value
            ? value.reason
            : undefined)
    if (isErrorReason(reason)) return `errors.reason.${reason}`
    const code = getErrorCode(value) ?? fallbackCode
    if (isErrorCode(code)) return `errors.code.${code}`
    return 'errors.generic'
}

/** The translated text of an error answer, through `t` of vue-i18n. */
export const errorText = (
    t: (key: string) => string,
    value: unknown,
    fallbackCode?: ErrorCode,
): string => t(errorTextKey(value, fallbackCode))
