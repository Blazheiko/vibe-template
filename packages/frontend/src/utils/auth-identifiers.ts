export function isEmail(value: string): boolean {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
}

export type IdentifierKind = 'email' | 'phone' | 'invalid'

// The whole string is a number: an optional "+", then digits and the separators people type.
// `looksLikePhoneNumber` of shared finds a number anywhere in a text (the backend's sign-in lookup
// uses it); a form deciding between an email and a phone looks at the whole field.
const PHONE_SHAPE = /^\+?[\d\s()-]+$/
const MIN_PHONE_DIGITS = 6

/**
 * feat-352 (Р2): what a typed identifier is. An email is checked first (`a+123456@x.io` is an
 * email); the backend still decides whether a number is valid.
 */
export function classifyIdentifier(value: string): IdentifierKind {
    const trimmed = value.trim()
    if (trimmed === '') return 'invalid'
    if (isEmail(trimmed)) return 'email'
    const digits = trimmed.replace(/\D/g, '').length
    return PHONE_SHAPE.test(trimmed) && digits >= MIN_PHONE_DIGITS ? 'phone' : 'invalid'
}

/**
 * feat-352: the forms take a number only in the international format, with "+" and the country
 * code, so registration, sign-in and reset all see it the same way (sign-in and reset send no
 * default country).
 */
export function isInternationalPhone(value: string): boolean {
    return value.trim().startsWith('+')
}
