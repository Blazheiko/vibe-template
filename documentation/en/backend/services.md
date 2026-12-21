---
sidebar:
    group: backend
    order: 70
---

# Services

A service is the **heart of the application**: this is where business rules, permission and resource-ownership checks, and orchestration of several repositories and external integrations (email, push, LLM, Sentry, Redis) live. A service does not know where the call came from — an HTTP controller, a WS handler, or a background script — and returns the result as an `AppResult<T>` value, not as an HTTP response.

## Why this layer exists

- **Business logic in one place.** A rule like "a user can delete only their own push subscription" or "after N failed attempts — `429`" is written once in the service and works the same for every entry point.
- **Independence from the transport.** A service has no access to `responseData`, cookies, or sockets. It can be called from any controller, from another service, or from a test without starting a server.
- **Explicit expected errors in the types.** What the client must tell apart (`NotFound`, `Conflict`, `RateLimited`, a wrong password), the service returns as `Result.err(AppError)`. TypeScript will not let a controller forget to handle such an error, and the tag unambiguously determines the HTTP status.
- **Infrastructure failures are thrown** ([ADR 0004](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0004-result-for-expected-outcomes.md)). A repository, Redis or S3 call is not wrapped: the exception reaches the transport, and `classifyError` produces a 500 `internal_error` (or 503 for Redis) with a log entry and a Sentry event. The session cookie the request already set (for example, after login) goes into the response; the handler's other cookies are discarded.
- **The main place for tests.** Since all the logic is here and the dependencies are plain ES imports, a service is tested with mocked repositories and transformers, without a DB.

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

## Structure

A service lives with its owner: a feature's in its folder `app/features/<name>/`, a shared one in a domain of [`app/shared/`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/shared), the WS channel's services in [`app/realtime/`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/realtime), a module's in its folder `app/modules/<name>/`. The domains of `app/shared` have no index files — imports go from the specific file.

| Where                                                                                                                             | What is there                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`app/features/<name>/`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/features)                  | A feature's services (`*-service.ts`): sign-in, MFA, notifications, support and so on; other features take them through the feature's `index.ts`                                                                                                                                                                                                                                                                                        |
| [`app/shared/audit/`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/shared/audit)                 | The audit log (`audit-service.ts`) and its retention (`audit-events-retention-service.ts`)                                                                                                                                                                                                                                                                                                                                              |
| [`app/shared/auth/`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/shared/auth)                   | The sign-in throttle (`auth-throttle-service.ts`), the WS token (`generate-ws-token-service.ts`), the session check, one-time tokens, the MFA proof requirement (`mfa/`)                                                                                                                                                                                                                                                                |
| [`app/shared/notifications/`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/shared/notifications) | Mail: the entry point of every mail is [`queued-email-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/notifications/queued-email-service.ts) (a token mail in the token's transaction through `issueTokenWithEmail`, a notice through `enqueueEmailNotice`, both through the [queue](/en/backend/queue)); the SMTP send (`email-service.ts`) only from queue jobs; the mail templates |
| [`app/shared/user/`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/shared/user)                   | User roles (`user-role-service.ts`, `role-assignment-service.ts`)                                                                                                                                                                                                                                                                                                                                                                       |
| [`app/shared/errors/`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/shared/errors)               | `AppError`/`AppResult`, 5xx logging (`reportAppError`), error-to-HTTP/WS mapping — not services, but what services return errors with                                                                                                                                                                                                                                                                                                   |
| [`app/realtime/`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/realtime)                         | The WS channel's services: broadcast, presence, online status, the admin channel, the WebSocket URL                                                                                                                                                                                                                                                                                                                                     |
| [`app/modules/<name>/`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/modules)                    | A module's services: LLM usage and budget ([`ai/usage/`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/modules/ai/usage)), Sentry ([`sentry/sentry-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/modules/sentry/sentry-service.ts)); other modules take them through the module's `index.ts`                                                               |

A file's layer is the suffix of its name. A few files of `app/shared` act as services without the `-service.ts` suffix (`session-guard.ts`, `one-time-token.ts` and so on): they are listed in `SHARED_UNSUFFIXED_SERVICES` in [layering.spec.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/architecture/layering.spec.ts) and held to the rules of a service; the list only shrinks.

The readiness check of `GET /api/ready` is a feature service: [`features/health/readiness-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/health/readiness-service.ts); `GET /api/ping` has no service.

## How services are declared

There is no DI container. A service is a module singleton object (`export const authService = { ... }`, [auth-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/auth/auth-service.ts)) or a standalone function (`export async function consumeAuthThrottle`, [auth-throttle-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/auth-throttle-service.ts)). Dependencies are plain ES imports of the repositories' and transformers' own modules: `./<name>-repository.js` inside a feature, `#app/shared/user/user-repository.js` and `#app/shared/user/user-transformer.js` for shared ones (see [Repositories](/en/backend/repositories)). A factory is used only for the AI adapter: `export const textAdapter = createTextAdapter()` in [ai-provider.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/modules/ai/ai-provider.ts).

## Results and errors

Services return `AppResult<T> = Result<T, AppError>` from `better-result` for expected outcomes, and throw on infrastructure failures. `AppError` is a union discriminated by `_tag` ([errors.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/errors/errors.ts)); the constructors are `badRequest` (400), `unauthorized` and `sessionRevoked` (401, `reason: session_revoked`), `forbidden` (403), `reauthRequired` (403, `reason: reauth_required` with the proof methods for step-up), `notFound` (404), `conflict` (409), `rateLimited` (429), `internal` (500, with a `cause`) and `internalMessage` (500, without a `cause`), `serviceUnavailable` (503), `completionPending` (503, `reason: mfa_completion_pending`) and `logoutRetry` (503, `reason: logout_retry`), and `upstreamError` (502) and `upstreamTimeout` (504) for AI provider failures. Repository calls are not wrapped ([ADR 0004](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0004-result-for-expected-outcomes.md)); a best-effort step (deleting an old file from S3) catches the exception locally and writes a `warn`. An example is [Step 6](/en/backend/adding-a-feature#step-6-service). An error's `reason` is only a value of the `ErrorReason` catalog; a service's internal signal is a separate result variant, not a `reason` ([Errors and responses](/en/backend/errors)).

Business rules (resource owner checks, throttle, token generation, messages) live in services.

## Testing services

`*.spec.ts` tests live next to the service. The pattern: mock the repository modules the service imports from (`#app/shared/user/user-repository.js`) and `#app/shared/user/user-transformer.js` with `vi.mock` (a feature service in `app/features/<name>/` mocks its own repository and transformer modules), import the service dynamically after the mocks, check `Result.isOk` / `Result.isError` for expected outcomes and `rejects` for a repository failure. A snippet from [push-subscription-service.spec.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/push-subscriptions/push-subscription-service.spec.ts) (a feature of the `push` module; the base feature `account` does the same in [account-service.spec.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/account/account-service.spec.ts)):

<!-- snippet: packages/backend/src/app/features/push-subscriptions/push-subscription-service.spec.ts -->

```ts
import { uid } from '../../../test-support/ids.js'
// …
vi.mock('./push-subscription-repository.js', () => ({
    pushSubscriptionRepository: pushSubscriptionRepositoryMock,
}))
// …
async function loadPushSubscriptionService() {
    return import('./push-subscription-service.js')
}

afterEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
})
// …
describe('pushSubscriptionService', () => {
    it('returns serialized subscriptions', async () => {
        pushSubscriptionRepositoryMock.findByUserIdWithLogs.mockResolvedValue([{ id: 1n }])

        const { pushSubscriptionService } = await loadPushSubscriptionService()
        const result = await pushSubscriptionService.getSubscriptions(uid(7))

        expect(Result.isOk(result)).toBe(true)
        expect(Result.isOk(result) ? result.value : result).toEqual({
            subscriptions: { serializedArray: [{ id: 1n }] },
        })
    })
```

## Call flow

```mermaid
flowchart LR
    R[Router + middleware] --> C[Controller]
    C -->|getTypedPayload, auth.getUserId| S[Service]
    S --> Repo[Repository]
    Repo --> DB[(PostgreSQL)]
    S --> T[Transformer]
    S -->|Result.ok| C
    S -->|Result.err AppError| E[mapControllerError]
    E -->|status + error payload| C
    C --> Resp[HTTP response]
    Repo -.->|exception| H[handleError / classifyError]
    H --> Resp
```

## Service checklist

- [ ] business rules, permission and ownership checks;
- [ ] repository calls (unwrapped, a failure is thrown) and serialization through transformers;
- [ ] external integrations (email, push, LLM, Sentry);
- [ ] `AppResult<T>` for expected outcomes, with no access to `responseData`.

## Related layers

- [Controllers](/en/backend/controllers) — HTTP/WS adapters: they accept a request and return a response.
- [Services](/en/backend/services) — business logic, return `AppResult<T>`.
- [Repositories](/en/backend/repositories) — the only place where SQL is written.
- [Transformers](/en/backend/transformers) — turning DB rows into public DTOs.

For the overall picture see [Architecture](/en/backend/architecture), and for a step-by-step example see [Adding a feature](/en/backend/adding-a-feature).
