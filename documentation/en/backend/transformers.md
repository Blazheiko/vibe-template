---
sidebar:
    group: backend
    order: 90
---

# Transformers

A transformer is a **pure serialization function**: it takes a row returned by a repository (with a `bigint` id, `Date` objects and internal fields) and turns it into a public DTO that is safe to send to the client as JSON.

## Why this layer exists

- **Data safety.** A `users` row contains the password hash and `sessionToken`. The transformer lists the fields it answers (an allow-list), so these fields, like any new column, never end up in a response even if a service returns the "whole user". Without this layer it is easy to leak something extra to the client by accident.
- **JSON compatibility.** `bigint` is not serialized by `JSON.stringify`, and `Date` must be returned in a single format. The transformer converts ids to `string` and dates to a UTC ISO string (`toISOString()`). The response schema describes this already-converted format — see [Response validation](/en/backend/response-validation#how-a-response-is-checked).
- **Stable public contract.** Internal column names (`created_at` in the DB) may change, while the client expects `createdAt`. The transformer is the one place that defines how an entity looks from the outside; derived fields (`emailVerified: boolean` instead of `emailVerifiedAt`) are added here too.
- **Reuse.** The same user is returned from login, registration and OAuth — all of them call `userTransformer.serialize`, so the response shape is identical. The fields it shares with the user of main/init are described by one schema, `UserBaseSchema` ([user.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/responses/user.ts)): sign-in and init have one shape (`createdAt`/`updatedAt`).
- **Easy to test.** A transformer has no dependencies or side effects: input row → output object.

```mermaid
flowchart LR
    R[Router + middleware] --> C[Controller]
    C --> S[Service]
    S --> Repo[Repository]
    Repo --> DB[(PostgreSQL)]
    S --> T[Transformer]
    T --> DTO[DTO]
    S -->|AppResult| C
    C --> Resp[HTTP / WS response]
```

## How they work

Transformers are objects with `serialize` / `serializeArray` methods (push subscriptions also have `serializeWithLogs` / `serializeArrayWithLogs`, and push logs have `serializeSummary`). The shared `userTransformer` is in [`app/shared/user/`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/user/user-transformer.ts); the transformers of features are in their folders `app/features/<name>/` (`auditEventTransformer`, `pushSubscriptionTransformer`, `pushNotificationLogTransformer`, `notificationTransformer`, `promptTransformer`, `profileTransformer`, `sessionTransformer`, `initUserTransformer`). They:

- turn ids into `EntityId` with `toEntityId` from [`app/shared/domain/ids.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/domain/ids.ts) (a branded id becomes text on the wire, ADR 0007; response schemas declare it `EntityIdSchema`, feat-268);
- convert `Date` to a UTC ISO string: the `*At` fields a schema declares `IsoDateTimeSchema` through `toIsoDateTime` / `toIsoDateTimeOrNull` from `shared/brand`, the rest through `toISOString()`. Text the server got ready-made (an ISO string from the session, a PostgreSQL `timestamp`, an encoded cursor, the public id of a session) is branded by the constructors of [`app/shared/domain/wire.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/domain/wire.ts) (the format `2026-10-25T10:00:00.000Z` does not depend on the process time zone); `pushSubscriptionTransformer` also renames `createdAt`/`updatedAt` → `created_at`/`updated_at` (the user keeps `createdAt`/`updatedAt`);
- strip sensitive fields: [user-transformer.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/user/user-transformer.ts) names every field of the answer and never `password`, `sessionToken` (the session namespace in Redis, see [Authentication](/en/backend/auth#what-usertoken-is)) or `webauthnUserHandle`; it adds the derived `emailVerified: boolean`.

<!-- snippet: packages/backend/src/app/shared/user/user-transformer.ts -->

```ts
serialize(user: UserRow): SerializedUser {
    return {
        id: toEntityId(user.id),
        name: user.name,
        email: user.email,
        phone: user.phone,
        emailVerified: user.emailVerifiedAt !== null,
        emailVerifiedAt: toIsoDateTimeOrNull(user.emailVerifiedAt),
        avatar: user.avatar,
        role: user.role,
        createdAt: toIsoDateTime(user.createdAt),
        updatedAt: toIsoDateTime(user.updatedAt),
    }
},
```

The result type of a user is derived from the response schema: `SerializedUser` is `Required<AuthUser>` from `packages/shared`, and `initUserTransformer` returns `Required<>` of the `user` of `InitResponseSchema`; `Required` makes the compiler ask for every declared field, and an extra field in the literal is an error. `SerializedPushSubscription` is still derived from the row type via `Omit<...> & {...}` and lives in the backend. Response schemas in [packages/shared/src/responses](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/responses/main-controller.ts) are described separately (ArkType). The DTO-to-schema match is checked by the compiler — `defineRoute` compares the controller result with the schema ([Handler response type](/en/backend/routing#handler-response-type)) — and by response validation at runtime ([Response validation](/en/backend/response-validation)).

## Where they are used

Transformers are called in **services**: `userTransformer` in [auth-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/auth/auth-service.ts); `pushSubscriptionTransformer` in [push-subscription-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/push-subscriptions/push-subscription-service.ts) and [push-subscription-statistics-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/push-subscriptions/push-subscription-statistics-service.ts).

`pushNotificationLogTransformer` is used in `push-subscription-service.ts` and inside `pushSubscriptionTransformer.serializeWithLogs`; `promptTransformer` in [prompt-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/prompts/prompt-service.ts) (`views()` / `view()`; the service caches DB rows and the controller gets prompts already serialized). It lives in the feature folder `app/features/prompts/`, like the transformers of the other features.

`mainService.init` calls `initUserTransformer` ([init-user-transformer.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/main/init-user-transformer.ts)): the user of main/init is the `users` row together with the profile (the name, the preferences and the revision of one read). Exceptions: admin lists, the knowledge base, and support and online history serialize rows in their own services without a dedicated transformer.

## Testing

Transformers are pure functions, so they are tested without mocks: [user-transformer.spec.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/user/user-transformer.spec.ts) checks that `password`, `sessionToken` and `webauthnUserHandle` do not end up in the DTO and that an unknown column of the row does not reach the answer (so does [init-user-transformer.spec.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/main/init-user-transformer.spec.ts)). In service tests, a transformer is mocked by the path of its module (in a feature, in its folder):

<!-- snippet: packages/backend/src/app/features/push-subscriptions/push-subscription-service.spec.ts -->

```ts
vi.mock('./push-subscription-transformer.js', () => ({
    pushSubscriptionTransformer: pushSubscriptionTransformerMock,
}))
```

## Related layers

- [Controllers](/en/backend/controllers) — HTTP/WS adapters: they accept a request and return a response.
- [Services](/en/backend/services) — business logic, return `AppResult<T>`.
- [Repositories](/en/backend/repositories) — the only place where SQL is written.
- [Transformers](/en/backend/transformers) — turning DB rows into public DTOs.

For the overall picture see [Architecture](/en/backend/architecture); for a step-by-step example see [Adding a feature](/en/backend/adding-a-feature).
