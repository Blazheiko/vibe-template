---
sidebar:
    group: backend
    order: 90
---

# Трансформери

Трансформер — це **чиста функція серіалізації**: вона бере рядок, який повернув репозиторій (з `bigint` id, об'єктами `Date` і внутрішніми полями), і перетворює його на публічний DTO, який можна безпечно віддати клієнту в JSON.

## Навіщо потрібен цей шар

- **Безпека даних.** Рядок `users` містить хеш пароля і `sessionToken`. Трансформер перелічує поля, які віддає (allow-list), тож такі поля, як і будь-яка нова колонка, не потраплять у відповідь, навіть якщо сервіс поверне «весь користувач». Без цього шару легко випадково віддати клієнту зайве.
- **JSON-сумісність.** `bigint` не серіалізується `JSON.stringify`, а `Date` треба віддавати в єдиному форматі. Трансформер приводить id до `string`, а дати — до ISO-рядка UTC (`toISOString()`). Схема відповіді описує вже цей формат — див. [Перевірка відповідей](/backend/response-validation#як-перевіряється-відповідь).
- **Стабільний публічний контракт.** Внутрішні назви колонок (`created_at` у БД) можуть змінюватися, а клієнт очікує `createdAt`. Трансформер — одне місце, де визначається, як сутність виглядає зовні; похідні поля (`emailVerified: boolean` замість `emailVerifiedAt`) теж додаються тут.
- **Повторне використання.** Один і той самий користувач повертається з логіну, реєстрації, OAuth — усі вони викликають `userTransformer.serialize`, тож форма відповіді однакова. Поля, спільні з користувачем main/init, описує одна схема `UserBaseSchema` ([user.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/responses/user.ts)): у входу й в init одна форма (`createdAt`/`updatedAt`).
- **Легко тестувати.** Трансформер не має залежностей і побічних ефектів: вхідний рядок → вихідний об'єкт.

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

## Як влаштовані

Трансформери — це об'єкти з методами `serialize` / `serializeArray` (у push-підписок ще `serializeWithLogs` / `serializeArrayWithLogs`, у логів push — `serializeSummary`). Спільний `userTransformer` лежить у [`app/shared/user/`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/user/user-transformer.ts); трансформери фіч лежать у їхніх папках `app/features/<name>/` (`auditEventTransformer`, `pushSubscriptionTransformer`, `pushNotificationLogTransformer`, `notificationTransformer`, `promptTransformer`, `profileTransformer`, `sessionTransformer`, `initUserTransformer`). Вони:

- приводять id до `EntityId` через `toEntityId` з [`app/shared/domain/ids.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/domain/ids.ts) (брендований id стає рядком на дроті, ADR 0007; схеми відповідей оголошують його `EntityIdSchema`, feat-268);
- переводять `Date` у ISO-рядок UTC: поля `*At`, які схема оголошує `IsoDateTimeSchema`, — через `toIsoDateTime` / `toIsoDateTimeOrNull` з `shared/brand`, решту — через `toISOString()`. Текст, який сервер отримав готовим (ISO із сесії, `timestamp` PostgreSQL, закодований курсор, публічний id сесії), брендують конструктори [`app/shared/domain/wire.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/domain/wire.ts) (формат `2026-10-25T10:00:00.000Z` не залежить від часового поясу процесу); `pushSubscriptionTransformer` ще перейменовує `createdAt`/`updatedAt` → `created_at`/`updated_at` (користувач лишає `createdAt`/`updatedAt`);
- прибирають чутливі поля: [user-transformer.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/user/user-transformer.ts) перелічує кожне поле відповіді й ніколи не називає `password`, `sessionToken` (простір імен сесій у Redis, див. [Автентифікація](/backend/auth#що-таке-usertoken)) і `webauthnUserHandle`; додає похідне `emailVerified: boolean`.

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

Тип результату користувача виводиться зі схеми відповіді: `SerializedUser` — це `Required<AuthUser>` з `packages/shared`, а `initUserTransformer` повертає `Required<>` від `user` з `InitResponseSchema`; `Required` змушує компілятор вимагати кожне оголошене поле, а зайве поле в літералі — помилка. `SerializedPushSubscription` досі виводиться з типу рядка через `Omit<...> & {...}` і живе в бекенді. Схеми відповідей у [packages/shared/src/responses](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/responses/main-controller.ts) описані окремо (ArkType). Відповідність DTO і схеми перевіряє компілятор — `defineRoute` звіряє результат контролера зі схемою ([Тип відповіді хендлера](/backend/routing#тип-відповіді-хендлера)) — і перевірка відповіді під час виконання ([Перевірка відповідей](/backend/response-validation)).

## Де використовуються

Трансформери викликаються в **сервісах**: `userTransformer` — у [auth-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/auth/auth-service.ts); `pushSubscriptionTransformer` — у [push-subscription-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/push-subscriptions/push-subscription-service.ts) і [push-subscription-statistics-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/push-subscriptions/push-subscription-statistics-service.ts).

`pushNotificationLogTransformer` — у `push-subscription-service.ts` і всередині `pushSubscriptionTransformer.serializeWithLogs`; `promptTransformer` — у [prompt-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/prompts/prompt-service.ts) (`views()` / `view()`; сервіс кешує рядки БД, а контролер отримує вже серіалізовані промпти). Він лежить у папці фічі `app/features/prompts/`, як і трансформери інших фіч.

`mainService.init` викликає `initUserTransformer` ([init-user-transformer.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/main/init-user-transformer.ts)): користувач main/init — рядок `users` разом із профілем (ім'я, налаштування й ревізія з одного читання). Обхід: адмінські списки, knowledge base, support- та online-історія серіалізують рядки у своїх сервісах без окремого трансформера.

## Тестування

Трансформери — чисті функції, тож їх тестують без моків: [user-transformer.spec.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/user/user-transformer.spec.ts) перевіряє, що `password`, `sessionToken` і `webauthnUserHandle` не потрапляють у DTO, а невідома колонка рядка не доходить до відповіді (так само [init-user-transformer.spec.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/main/init-user-transformer.spec.ts)). У тестах сервісів трансформер мокають за шляхом його модуля (для фічі — у її папці):

<!-- snippet: packages/backend/src/app/features/push-subscriptions/push-subscription-service.spec.ts -->

```ts
vi.mock('./push-subscription-transformer.js', () => ({
    pushSubscriptionTransformer: pushSubscriptionTransformerMock,
}))
```

## Суміжні шари

- [Контролери](/backend/controllers) — HTTP/WS-адаптери: приймають запит і віддають відповідь.
- [Сервіси](/backend/services) — бізнес-логіка, повертають `AppResult<T>`.
- [Репозиторії](/backend/repositories) — єдине місце, де пишеться SQL.
- [Трансформери](/backend/transformers) — перетворення рядків БД на публічні DTO.

Загальна схема — [Архітектура](/backend/architecture), покроковий приклад — [Додавання фічі](/backend/adding-a-feature).
