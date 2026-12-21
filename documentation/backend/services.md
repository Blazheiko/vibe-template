---
sidebar:
    group: backend
    order: 70
---

# Сервіси

Сервіс — це **серце застосунку**: тут живуть бізнес-правила, перевірка прав і власності ресурсів, оркестрація кількох репозиторіїв і зовнішніх інтеграцій (email, push, LLM, Sentry, Redis). Сервіс не знає, звідки прийшов виклик — з HTTP-контролера, WS-обробника чи фонового скрипта, — і повертає результат як значення `AppResult<T>`, а не як HTTP-відповідь.

## Навіщо потрібен цей шар

- **Бізнес-логіка в одному місці.** Правило «користувач може видалити лише свою push-підписку» або «після N невдалих спроб — `429`» описане один раз у сервісі й однаково працює для всіх точок входу.
- **Незалежність від транспорту.** Сервіс не має доступу до `responseData`, cookies і сокетів. Його можна викликати з будь-якого контролера, з іншого сервісу чи з тесту без підняття сервера.
- **Явні очікувані помилки в типах.** Те, що клієнт має розрізняти (`NotFound`, `Conflict`, `RateLimited`, невірний пароль), сервіс повертає як `Result.err(AppError)`. TypeScript не дасть контролеру забути обробити таку помилку, а тег однозначно визначає HTTP-статус.
- **Збої інфраструктури кидаються** ([ADR 0004](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0004-result-for-expected-outcomes.md)). Виклик репозиторію, Redis чи S3 не обгортається: виняток доходить до транспорту, і `classifyError` дає 500 `internal_error` (або 503 для Redis) з логом і подією в Sentry. Cookie сесії, яку запит уже виставив (наприклад, після логіну), іде у відповідь; інші cookies обробника відкидаються.
- **Головне місце для тестів.** Оскільки вся логіка тут, а залежності — звичайні ES-імпорти, сервіс тестується з моками репозиторіїв і трансформерів, без БД.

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

## Структура

Сервіс лежить у власника: сервіс фічі — у її папці `app/features/<назва>/`, спільний — у домені [`app/shared/`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/shared), сервіси WS-каналу — у [`app/realtime/`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/realtime), сервіс модуля — у його папці `app/modules/<назва>/`. Index-файлів у доменах `app/shared` немає — імпорт іде з конкретного файлу.

| Де                                                                                                                                | Що там                                                                                                                                                                                                                                                                                                                                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`app/features/<назва>/`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/features)                 | Сервіси фічі (`*-service.ts`): вхід, MFA, сповіщення, підтримка тощо; інші фічі беруть їх через `index.ts` фічі                                                                                                                                                                                                                                                                                                   |
| [`app/shared/audit/`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/shared/audit)                 | Журнал аудиту (`audit-service.ts`) і його ретенція (`audit-events-retention-service.ts`)                                                                                                                                                                                                                                                                                                                          |
| [`app/shared/auth/`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/shared/auth)                   | Throttle входу (`auth-throttle-service.ts`), WS-токен (`generate-ws-token-service.ts`), перевірка сесії, одноразові токени, вимога MFA-доказу (`mfa/`)                                                                                                                                                                                                                                                            |
| [`app/shared/notifications/`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/shared/notifications) | Пошта: точка входу для кожного листа — [`queued-email-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/notifications/queued-email-service.ts) (лист токена в транзакції токена через `issueTokenWithEmail`, сповіщення через `enqueueEmailNotice`, обидва через [чергу](/backend/queue)); SMTP-відправка (`email-service.ts`) лише з задач черги; шаблони листів |
| [`app/shared/user/`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/shared/user)                   | Ролі користувача (`user-role-service.ts`, `role-assignment-service.ts`)                                                                                                                                                                                                                                                                                                                                           |
| [`app/shared/errors/`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/shared/errors)               | `AppError`/`AppResult`, логування 5xx (`reportAppError`), мапінг помилок у HTTP/WS — не сервіси, а те, чим сервіси повертають помилки                                                                                                                                                                                                                                                                             |
| [`app/realtime/`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/realtime)                         | Сервіси WS-каналу: broadcast, присутність, онлайн-статус, адмінський канал, URL WebSocket                                                                                                                                                                                                                                                                                                                         |
| [`app/modules/<назва>/`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/modules)                   | Сервіси модуля: облік і бюджет LLM ([`ai/usage/`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/modules/ai/usage)), Sentry ([`sentry/sentry-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/modules/sentry/sentry-service.ts)); інші модулі беруть їх через `index.ts` модуля                                                          |

Шар файлу визначає суфікс його імені. Кілька файлів `app/shared` працюють як сервіси без суфікса `-service.ts` (`session-guard.ts`, `one-time-token.ts` тощо): вони перелічені в `SHARED_UNSUFFIXED_SERVICES` у [layering.spec.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/architecture/layering.spec.ts) і тримаються правил сервісу; список лише скорочується.

Перевірка готовності `GET /api/ready` — сервіс фічі: [`features/health/readiness-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/health/readiness-service.ts); у `GET /api/ping` сервісу немає.

## Як сервіси оголошуються

DI-контейнера немає. Сервіс — модульний синглтон-об'єкт (`export const authService = { ... }`, [auth-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/auth/auth-service.ts)) або окрема функція (`export async function consumeAuthThrottle`, [auth-throttle-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/auth-throttle-service.ts)). Залежності — звичайні ES-імпорти власних модулів репозиторіїв і трансформерів: `./<назва>-repository.js` у фічі, `#app/shared/user/user-repository.js` і `#app/shared/user/user-transformer.js` для спільних (див. [Репозиторії](/backend/repositories)). Фабрика використовується лише для AI-адаптера: `export const textAdapter = createTextAdapter()` у [ai-provider.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/modules/ai/ai-provider.ts).

## Результати та помилки

Сервіси повертають `AppResult<T> = Result<T, AppError>` з `better-result` для очікуваних результатів, а збої інфраструктури кидають. `AppError` — дискримінований union за `_tag` ([errors.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/errors/errors.ts)); конструктори: `badRequest` (400), `unauthorized` і `sessionRevoked` (401, `reason: session_revoked`), `forbidden` (403), `reauthRequired` (403, `reason: reauth_required` і способи підтвердження для step-up), `notFound` (404), `conflict` (409), `rateLimited` (429), `internal` (500, з `cause`) і `internalMessage` (500, без `cause`), `serviceUnavailable` (503), `completionPending` (503, `reason: mfa_completion_pending`) і `logoutRetry` (503, `reason: logout_retry`), `upstreamError` (502) і `upstreamTimeout` (504) для збоїв AI-провайдера. Виклики репозиторіїв не обгортаються ([ADR 0004](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0004-result-for-expected-outcomes.md)); best-effort крок (видалити старий файл з S3) ловить виняток локально і пише `warn`. Приклад — [Крок 6](/backend/adding-a-feature#крок-6-service). `reason` помилки — лише значення каталогу `ErrorReason`; внутрішній сигнал сервісу — окремий варіант результату, а не `reason` ([Помилки й відповіді](/backend/errors)).

Бізнес-правила (перевірка власника ресурсу, throttle, генерація токенів, повідомлення) живуть у сервісах.

## Тести сервісів

Тести `*.spec.ts` лежать поруч із сервісом. Патерн: замокати модулі репозиторіїв, з яких сервіс імпортує (`#app/shared/user/user-repository.js`), і `#app/shared/user/user-transformer.js` через `vi.mock` (сервіс фічі в `app/features/<name>/` мокає власні модулі репозиторію й трансформера), імпортувати сервіс динамічно після моків, перевіряти `Result.isOk` / `Result.isError` для очікуваних результатів і `rejects` для збою репозиторію. Фрагмент з [push-subscription-service.spec.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/push-subscriptions/push-subscription-service.spec.ts) (фіча модуля `push`; базова фіча `account` робить те саме в [account-service.spec.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/account/account-service.spec.ts)):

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

## Потік виклику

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
    Repo -.->|виняток| H[handleError / classifyError]
    H --> Resp
```

## Чек-лист сервісу

- [ ] бізнес-правила, перевірка прав і власності;
- [ ] виклики репозиторіїв (без обгортки, збій кидається) і серіалізація через трансформери;
- [ ] зовнішні інтеграції (email, push, LLM, Sentry);
- [ ] `AppResult<T>` для очікуваних результатів, без доступу до `responseData`.

## Суміжні шари

- [Контролери](/backend/controllers) — HTTP/WS-адаптери: приймають запит і віддають відповідь.
- [Сервіси](/backend/services) — бізнес-логіка, повертають `AppResult<T>`.
- [Репозиторії](/backend/repositories) — єдине місце, де пишеться SQL.
- [Трансформери](/backend/transformers) — перетворення рядків БД на публічні DTO.

Загальна схема — [Архітектура](/backend/architecture), покроковий приклад — [Додавання фічі](/backend/adding-a-feature).
