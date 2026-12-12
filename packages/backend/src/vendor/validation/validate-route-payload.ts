import { ValidationError } from '#vendor/validation/errors/validation-error.js'
import type { Validator } from '#vendor/contracts/validator.js'

export const validateRoutePayload = <TPayload>(
    validator: Validator<TPayload>,
    payload: unknown,
): TPayload => {
    const out = validator.validate(payload)
    if (!out.ok) {
        throw new ValidationError(out.messages, undefined, out.issues)
    }

    return out.value
}
