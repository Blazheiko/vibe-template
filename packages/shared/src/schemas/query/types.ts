// What a client may send in a query string is what the schema accepts, in the client's own
// words: a schema parses strings, so its input type says `string` where the handler gets a
// number, while a client may pass a number and let the URL builder turn it into text.
// `QueryInputOf` derives that type from the schema (feat-183): the keys and their optionality
// come from the input of the schema, the value from what the schema hands to the handler.
import type { Brand } from '../../brand/index.js'

export type DateString = string
export type PositiveIntInput = string | number

/**
 * A value as a client sends it: the parsed number, date or flag, or its text. A branded value
 * (an `EntityId` the schema checked) is sent as its plain text (feat-268, plan Р8): the client
 * writes a string, and the handler gets the brand from the parsed query.
 */
export type QueryWireValue<T> =
    T extends Brand<infer Base, unknown>
        ? QueryWireValue<Base>
        : // feat-271: a list of branded values is sent as a list of their texts.
          T extends readonly (infer E)[]
          ? QueryWireValue<E>[]
          : PlainWireValue<T>

type PlainWireValue<T> = T extends number
    ? number | string
    : T extends Date
      ? DateString
      : T extends boolean
        ? boolean | 'true' | 'false'
        : T

type Flatten<T> = { [K in keyof T]: T[K] } & {}

type WireFields<TIn, TOut> = Flatten<{
    [K in keyof TIn]: QueryWireValue<Exclude<K extends keyof TOut ? TOut[K] : TIn[K], undefined>>
}>

/** The query a client sends to a route whose query schema is `TSchema`. */
export type QueryInputOf<TSchema extends { inferIn: object; infer: object }> = WireFields<
    TSchema['inferIn'],
    TSchema['infer']
>

// The two-function comparison is the standard way to ask a type system whether two types are
// identical (not merely assignable); its type parameters exist to be compared.
/* eslint-disable @typescript-eslint/no-unnecessary-type-parameters */
export type AssertEqual<A, B> =
    (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false
export type Expect<T extends true> = T

/** `true` for `any` only: `1 & T` is `never` for every other type, so `0` fits it only then. */
export type IsAny<T> = 0 extends 1 & T ? true : false

/**
 * Mutual assignability that refuses `any` (feat-321): structurally equal types are the same (an
 * intersection and the flat object, as ArkType infers them), and `any` on either side is never
 * the same as anything, so a schema that lost its type does not pass. Use `AssertEqual` where
 * identity is wanted (unions of literals).
 */
export type Same<A, B> =
    IsAny<A> extends true
        ? false
        : IsAny<B> extends true
          ? false
          : [A] extends [B]
            ? [B] extends [A]
                ? true
                : false
            : false
