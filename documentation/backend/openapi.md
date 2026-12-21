---
sidebar:
    group: backend
    order: 125
---

# OpenAPI

`make openapi` (`pnpm --filter backend openapi`) пише документ OpenAPI 3.1 HTTP-маршрутів у `packages/backend/dist/openapi.json`. Файл — згенерований вихід, у репозиторій не комітиться; після зміни маршруту згенеруйте його заново. Передайте його генератору клієнта чи будь-якому переглядачу OpenAPI: бекенд UI для нього не віддає.

Документ будується з того самого результату, що й [`GET /<prefix>/doc/routes`](/backend/routing#інтроспекція-маршрутів-і-api-playground), тож каже не більше й не менше, ніж карта маршрутів:

1. [`serializeRoutesDoc`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/serialize-routes.ts) серіалізує таблицю маршрутів разом із middleware ядра застосунку, як сервер для `/doc/routes`;
2. [`buildOpenApiDocument`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/openapi.ts) (ядро) перетворює цей результат на OpenAPI. Він читає лише серіалізовані метадані, ніколи — об'єкт маршруту;
3. [`app/http/openapi-document.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/openapi-document.ts) дає йому те, що належить застосунку: ім'я сесійної cookie (`config/session.ts`), ім'я заголовка CSRF (`config/csrf.ts`), описи обох схем і конверт помилки `CanonicalErrorResponseSchema` з `shared/responses`.

Скрипт ([`scripts/openapi.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/scripts/openapi.ts)) не відкриває з'єднань і не потребує сервісів: головний клієнт Redis лінивий (`connectMainRedis()` викликають лише сервер і CLI, що працюють з Redis), а пули PG підключаються на першому запиті. Без `APP_KEY` (свіжий клон, CI) його заступає випадковий ключ для цього процесу: документ не читає жодного секрету. Ім'я cookie залежить від `SESSION_COOKIE_HOST_PREFIX` середовища, у якому запущено скрипт (`uapi` локально, `__Host-uapi` у production-like).

## Що містить документ

| OpenAPI               | З карти маршрутів                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| шлях                  | Повний шлях `/<prefix>/…`, як його будує клієнт (`contractPath` або префікси груп і `url`); `:name` стає `{name}`.                                                                                                                                                                                                                                                                                              |
| `parameters`          | `pathParams` — обов'язкові рядкові path-параметри з `pattern` і `maxLength` ядра (`parameter-checker.ts`); властивості `querySchema` — query-параметри за тим, що надсилає клієнт (`string.integer.parse` — рядок цифр).                                                                                                                                                                                        |
| `requestBody`         | `inputSchema` для кожного дозволеного типу тіла. Multipart-тіло — об'єкт текстових полів `inputSchema` плюс по одній бінарній частині (`contentMediaType: application/octet-stream`) на кожне поле з `files`, обов'язкове, якщо його не оголошено необов'язковим. Саме тіло обов'язкове, якщо його схема не приймає `{}` (порожня форма).                                                                       |
| `responses`           | По запису на кожен статус з `responses`. Успіх (`200` або оголошений `successStatus`) має `outputSchema` без гілки помилки, `302` — заголовок `Location` без тіла; кожен статус помилки — `#/components/schemas/ErrorResponse`. `default` покриває помилку, яку відповідає сам хендлер (`404`…). `204` (хендлер повертає `null`) не перелічується: `successStatus` для нього немає, тож операція показує `200`. |
| `security`            | `security` маршруту однією вимогою (усі схеми разом) або `[]`.                                                                                                                                                                                                                                                                                                                                                  |
| `x-middlewares`       | Middleware, які виконує маршрут, спершу middleware груп.                                                                                                                                                                                                                                                                                                                                                        |
| `tags`, `operationId` | Перший сегмент шляху під префіксом; метод і шлях, параметр як `By<Name>` (`post_avatar_upload`, `post_notifications_ById_read`).                                                                                                                                                                                                                                                                                |
| `components.schemas`  | `ErrorResponse`: канонічний конверт помилки.                                                                                                                                                                                                                                                                                                                                                                    |
| `securitySchemes`     | `sessionCookie` (`apiKey` у cookie) і `csrfToken` (`apiKey` у заголовку) з іменами з конфігурації.                                                                                                                                                                                                                                                                                                              |

Статуси й безпеку виведено з того, що виконує маршрут, разом із middleware його груп: див. [Маршрутизація → Формат відповіді](/backend/routing#формат-відповіді-версія-1). Наприклад, `POST /api/avatar/upload` сам не називає жодного middleware; його `authenticatedGroup` виконує `session_web`, `csrf_guard` і `auth_guard`, тож операція вимагає `sessionCookie` і `csrfToken` і перелічує `200, 400, 401, 403, 413, 415, 422, 429, 503`. OAuth `callback` оголошує `successStatus: 302`, тож перелічує `302` з `Location` замість `200`. `GET` за `csrf_guard` токена не потребує: guard перевіряє лише небезпечні методи.

Перевірка CSRF також звіряє `Sec-Fetch-Site`, а з `CSRF_STRICT_ORIGIN` (типово увімкнено) — `Origin` або `Referer` небезпечного запиту з дозволеними origin (`CSRF_ALLOWED_ORIGINS`). Браузер надсилає їх сам; інший клієнт надсилає `Origin` сам. Це сказано в описі `csrfToken`, бо схеми для цього в OpenAPI немає.

Схеми — JSON Schema 2020-12 з ArkType (`toJsonSchema()`), діалект OpenAPI 3.1. Те, чого JSON Schema не виражає, пропущено, як і в `/doc/routes`: предикат `.narrow()` (форма, яку він звужує, лишається), морф (описано його входом), гілка `undefined` (`{ not: {} }`, якій не відповідає жодне JSON-значення).

## Чого документ не містить

- **WebSocket-маршрутів.** OpenAPI не має для них форми; їх описують `/doc/routes` і [API playground](/playground/).
- **Помилок хендлера за статусом.** `404` чи `409`, які відповідає контролер, покриває `default`, а не перелік: жоден маршрут їх не оголошує.

## Опис middleware

Middleware каже карті маршрутів (а отже й документу), що відповідає і чого потребує, через `describeMiddleware` з [`vendor/routing/middleware-doc.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/middleware-doc.ts). `csrf_guard` в [`app/http/csrf-guard.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/csrf-guard.ts):

<!-- snippet: packages/backend/src/app/http/csrf-guard.ts -->

```ts
export default describeMiddleware(csrfGuard, {
    responses: [{ status: 403, description: 'CSRF check failed' }],
    security: ['sessionCookie', 'csrfToken'],
    methods: [...UNSAFE_METHODS],
})
```

Кожен middleware ядра має опис: `app/http/kernel-middleware-docs.spec.ts` падає на middleware без нього, а той, що нічого не відповідає, має порожній опис (`{}`). Ядро не називає жодного middleware застосунку: описи читаються через мапи ядра застосунку, які сервер отримує разом із маршрутами.

## Тести

- [`vendor/routing/openapi.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/openapi.spec.ts): шляхи, параметри, тіла, статуси й безпека на малій таблиці маршрутів; документ валідний.
- [`app/http/openapi-document.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/openapi-document.spec.ts): документ справжньої таблиці маршрутів — валідний OpenAPI 3.1, має по операції на кожен HTTP-маршрут, схему кожної успішної відповіді й імена з конфігурації.
- [`app/http/openapi-conformance.transport.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/openapi-conformance.transport.spec.ts): запити, зібрані лише з документа (шлях, path-параметри, тіло, cookie і заголовок його безпеки), проходять справжні маршрути й ядро middleware на справжньому сервері uWebSockets.js, а кожна відповідь має перелічений статус і відповідає його схемі. Приклади: path-параметр (`notifications/:id/read`), multipart-завантаження аватара, middleware, успадковані маршрутом від групи, і один маршрут, що відповідає `200`, `401`, `403` і `415`.

Валідність перевіряється проти офіційної схеми OpenAPI 3.1 (копія в [`test-support/openapi-3.1.schema.json`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/test-support/openapi-3.1.schema.json)) через Ajv, плюс кожен Schema Object — проти JSON Schema 2020-12, і кожен `$ref`: [`test-support/openapi-validate.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/test-support/openapi-validate.ts). Усі три тести входять у `pnpm test` і `make check`.
