---
sidebar:
    group: first-day
    order: 60
    label: '6. Перший маршрут'
---

# Перший маршрут

За 15 хвилин ви додасте до бекенду маршрут `GET /api/hello`, який вітає користувача на ім'я. Тут немає бази даних, [міграцій](/reference/glossary#міграція) і [авторизації](/reference/glossary#автентифікація-і-авторизація): лише чотири шари, через які проходить будь-який запит. Після цієї вправи повний туторіал [Як додати фічу](/backend/adding-a-feature) читатиметься значно легше.

::: info Перед читанням

- Проєкт запущено за [Швидким стартом](/guide/getting-started) (`pnpm dev`).
- Прочитано [Як влаштований бекенд](/guide/how-backend-works): ви знаєте, що таке route, controller і service.

:::

## Що вийде

```bash
curl 'http://127.0.0.1:3000/api/hello?name=Olena'
```

```json
{ "status": "ok", "message": "Hello, Olena!" }
```

| Шар               | Файл                                                          | Що робить                                                                                          |
| ----------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Схеми             | `packages/shared/src/features/hello/schemas.ts`               | Які [query-параметри](/reference/glossary#query-параметри) приймає маршрут і як виглядає відповідь |
| Service           | `packages/backend/src/app/features/hello/hello-service.ts`    | Бізнес-правило: як вітати                                                                          |
| Controller        | `packages/backend/src/app/features/hello/hello-controller.ts` | Бере query, викликає сервіс, формує відповідь                                                      |
| Контракт          | `packages/shared/src/features/hello/contract.ts`              | Метод, шлях і типи маршруту для бекенду й фронтенду                                                |
| Route             | `packages/backend/src/app/features/hello/routes.ts`           | Зв'язує контракт з його схемами й контролером                                                      |
| Таблиця маршрутів | `packages/backend/src/app/routes/http-routes.ts`              | Додає маршрути фічі на сервер                                                                      |

Бекенд-частина живе в одній папці, `app/features/hello/`: фіча тримає свій service, controller і маршрути поруч. Її схеми й контракт лежать у `shared/src/features/hello/`, їх імпортують за цим шляхом: жоден index не правиться.

Увесь код нижче реально додано в чисту копію шаблону і перевірено `pnpm typecheck`, тестом і запитами `curl`.

## Крок 1. Контракт у `shared`

Спершу описуємо, що маршрут приймає і що повертає. Ці описи живуть у пакеті `shared`, щоб їх могли імпортувати і бекенд, і фронтенд: один файл схем на фічу, `packages/shared/src/features/<name>/schemas.ts`.

**Вхід.** Параметр `name` необов'язковий (`?` у ключі), від 1 до 50 символів. Мова схем — [arktype](https://arktype.io/): рядок `'1 <= string <= 50'` читається як «рядок довжиною від 1 до 50».

```ts
// packages/shared/src/features/hello/schemas.ts
import { type } from '@arktype/type'

import { CanonicalErrorResponseSchema } from '../../responses/error-response.js'

export const HelloQuerySchema = type({
    'name?': '1 <= string <= 50',
})

export type HelloQuery = typeof HelloQuerySchema.infer
```

`HelloQuery` — звичайний TypeScript-тип `{ name?: string }`, виведений зі схеми. Схема перевіряє дані під час виконання, тип — під час компіляції. Пишете одне, отримуєте обидва.

**Відповідь.** Або успіх з повідомленням, або стандартна помилка шаблону (`CanonicalErrorResponseSchema`). Додайте в той самий файл:

```ts
export const HelloResponseSchema = type.or(
    { status: "'ok'", message: 'string' },
    CanonicalErrorResponseSchema,
)
export type HelloResponse = typeof HelloResponseSchema.infer
```

Бекенд імпортує файл як `shared/features/hello/schemas` (export `./features/*/schemas` у [packages/shared/package.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/package.json)): index, куди треба дописати рядок, немає. Перебудовувати пакет не треба: dev-сервер бекенду (`pnpm dev`) і тести читають `packages/shared/src` напряму, а `pnpm typecheck` сам збирає `shared`.

## Крок 2. Service

Сервіс — це місце для бізнес-правил. Наше правило: без імені вітаємо світ, ім'я обрізаємо від пробілів, а ім'я з одних пробілів вважаємо помилкою.

```ts
// packages/backend/src/app/features/hello/hello-service.ts
import { Result } from 'better-result'

import { badRequest, type AppResult } from '#app/services/shared/errors.js'

export const helloService = {
    greet(name?: string): AppResult<{ message: string }> {
        if (name === undefined) {
            return Result.ok({ message: 'Hello, world!' })
        }

        const trimmed = name.trim()
        if (trimmed === '') {
            return Result.err(badRequest('Name must not be blank'))
        }

        return Result.ok({ message: `Hello, ${trimmed}!` })
    },
}
```

Зверніть увагу:

- сервіс нічого не знає про HTTP: ні запиту, ні статус-кодів. Його можна викликати з HTTP-контролера, з WebSocket або з тесту;
- помилка не кидається через `throw`, а повертається як `Result.err(...)`. Тип `AppResult` змушує того, хто викликає, перевірити результат. Хелпер `badRequest` з [errors.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/services/shared/errors.ts) пізніше перетвориться на HTTP `400`.

Чому порожній рядок не дійде сюди, а рядок з пробілів дійде? Схема з кроку 1 відсікає `name=` (довжина 0), а `name=%20%20` має довжину 2 і проходить. Перевірка форми даних — у схемі, перевірка змісту — у сервісі.

## Крок 3. Controller

Контролер перекладає HTTP на виклик сервісу і назад. Що є в `context` і як з ним працювати — див. [HttpContext докладно](/backend/controllers#httpcontext-докладно).

```ts
// packages/backend/src/app/features/hello/hello-controller.ts
import { Result } from 'better-result'
import type { HelloQuery, HelloResponse } from 'shared/features/hello/schemas'

import type { HttpContext } from '#vendor/types/types.js'
import { mapControllerError } from '#app/controllers/shared/controller-error.js'
import { helloService } from './hello-service.js'

export default {
    hello: (context: HttpContext<unknown, HelloQuery>): HelloResponse => {
        const result = helloService.greet(context.httpData.query.name)
        if (Result.isError(result)) {
            return mapControllerError(context, result.error)
        }

        return { status: 'ok', message: result.value.message }
    },
}
```

- `HttpContext<unknown, HelloQuery>`: перший параметр — тип тіла запиту (у GET його немає), другий — тип query. Завдяки йому `context.httpData.query.name` має тип `string | undefined`.
- `mapControllerError` виставляє HTTP-статус за типом помилки (`badRequest` → `400`) і формує стандартну відповідь з `code` і `message`.
- Тип повернення `HelloResponse` береться зі `shared`: якщо повернути щось інше, `pnpm typecheck` це покаже.
- Сервіс імпортується відносним шляхом: це файл тієї самої фічі. Handler — стрілкова властивість, тож маршрут передає його без `.bind`.

## Крок 4. Route

Залишилось сказати серверу, що `GET /api/hello` обробляє наш контролер. Кожен HTTP-маршрут шаблону оголошено через **контракт**, зі схемами поруч ([Маршрутизація](/backend/routing#http-маршрути-defineroute)), тож тут три невеликі зміни.

**Контракт.** Метод, повний шлях під префіксом `api` і типи query й відповіді. Схеми імпортуються лише як типи, тому фронтенд може імпортувати контракт без них. Тип query, як і в наявних контрактах, виводить [`QueryInputOf`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/schemas/query/types.ts): те, що клієнт може передати в рядку запиту:

```ts
// packages/shared/src/features/hello/contract.ts
import { contract } from '../../contracts/core.js'
import type { QueryInputOf } from '../../schemas/query/types.js'
import type { HelloQuerySchema, HelloResponse } from './schemas.js'

export const helloContracts = {
    hello: contract<undefined, QueryInputOf<typeof HelloQuerySchema>, HelloResponse>()(
        'get',
        '/hello',
    ),
} as const
```

Його імпортують як `shared/features/hello/contract`, і знову без правки index.

**Маршрут.** Один виклик `defineRoute` зв'язує контракт з runtime-схемами query й відповіді та з контролером. Він звіряє їх з типами контракту: якщо ключі `HelloQuerySchema` розійдуться з query контракту, `pnpm typecheck` покаже це на рядку `schemas:`.

```ts
// packages/backend/src/app/features/hello/routes.ts
import { helloContracts } from 'shared/features/hello/contract'
import { HelloQuerySchema, HelloResponseSchema } from 'shared/features/hello/schemas'

import type { HttpRouteList } from '#app/routing/contract-types.js'
import { defineRoute } from '#app/routing/contract-route.js'
import HelloController from './hello-controller.js'

export const helloRoutes: HttpRouteList = [
    {
        group: [
            defineRoute({
                contract: helloContracts.hello,
                schemas: { query: HelloQuerySchema, response: HelloResponseSchema },
                handler: HelloController.hello,
                description: 'Say hello',
            }),
        ],
        description: 'Hello routes',
        middlewares: ['session_web', 'csrf_guard'],
        prefix: 'hello',
    },
]
```

**Таблиця маршрутів.** Відкрийте [http-routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/routes/http-routes.ts): він збирає маршрути всіх фіч. Імпортуйте нові маршрути після інших імпортів `#app/features/…/routes.js` і додайте їх останнім елементом масиву, перед `] satisfies HttpRouteList`:

```ts
import { helloRoutes } from '#app/features/hello/routes.js'
// ...
    ...helloRoutes,
] satisfies HttpRouteList
```

- Шлях контракту `/hello` + глобальний префікс `api` = `/api/hello`. `prefix: 'hello'` групи має бути початком шляху контракту, інакше сервер не стартує.
- Схема `query` маршруту — ядро перевірить query за нею **до** виклику контролера. Невідомі параметри відхиляються (строга політика за замовчуванням).
- Маршрут відкритий для всіх: входу не потрібно. `session_web` і `csrf_guard` роблять його **веб-маршрутом**, який може викликати наш фронтенд: запит без cookie отримує анонімну сесію, а `GET` не потребує CSRF-токена. Кожен маршрут поза веб-групами — маршрут публічного API, і його перелічено в [`web-and-api-routes.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/routes/web-and-api-routes.spec.ts) ([Веб-маршрути і публічне API](/backend/web-and-api-routes)). Як закрити маршрут для незалогінених, показано в [Як додати фічу](/backend/adding-a-feature#крок-8-контракт-і-маршрути).
- Схема `response` описує відповідь для документації API та [API Playground](/playground/). Під час розробки сервер ще й перевіряє за нею кожну відповідь контролера: якщо вона не збігається зі схемою, клієнт отримає `500`, а в лозі буде шлях до поля, що не збіглося. Див. [Перевірка відповідей](/backend/response-validation). Ще до запуску TypeScript звіряє зі схемою те, що повертає контролер, тому анотацію `HelloResponse` у контролері лишаємо ([Тип відповіді хендлера](/backend/routing#тип-відповіді-хендлера)).

`pnpm dev` перезапустить бекенд сам, коли ви збережете файл.

## Крок 5. Перевірка

```bash
B=http://127.0.0.1:3000/api
curl -s "$B/hello"
curl -s "$B/hello?name=Olena"
```

```json
{"status":"ok","message":"Hello, world!"}
{"status":"ok","message":"Hello, Olena!"}
```

Тепер зламайте запит і подивіться, хто його зупинить:

| Запит                    | Статус | Хто відповів                      | Тіло відповіді (скорочено)                                                   |
| ------------------------ | ------ | --------------------------------- | ---------------------------------------------------------------------------- |
| `?name=%20%20` (пробіли) | `400`  | сервіс, правило «не порожнє ім'я» | `{"status":"error","message":"Name must not be blank","code":"bad_request"}` |
| `?name=`                 | `422`  | схема: довжина менша за 1         | `"code":"validation_failed"`, `"messages":["name must be non-empty"]`        |
| `?nick=Olena`            | `422`  | схема: невідомий параметр         | `"messages":["nick must be removed"]`                                        |
| `?name=` + 51 символ     | `422`  | схема: довжина більша за 50       | `"messages":["name must be at most length 50 (was 51)"]`                     |

Повна відповідь `422`:

```json
{
    "status": "error",
    "code": "validation_failed",
    "message": "Validation failure",
    "details": {
        "kind": "validation",
        "messages": ["name must be non-empty"],
        "issues": [{ "path": "name", "message": "name must be non-empty" }]
    }
}
```

`422` приходить ще до вашого контролера: ядро перевіряє query раніше (див. [Як влаштований бекенд](/guide/how-backend-works#шлях-одного-запиту)). Ваш код отримує лише дані, які вже відповідають схемі.

## Крок 6 (за бажанням). Тест сервісу

Сервіс — звичайна функція без HTTP і бази, тож тест простий:

```ts
// packages/backend/src/app/features/hello/hello-service.spec.ts
import { Result } from 'better-result'
import { describe, expect, it } from 'vitest'
import { helloService } from './hello-service.js'

// `Result.isOk(result) ? result.value : result`: the value of an ok result, the result itself
// otherwise, so a wrong branch fails the assertion with what came back.
describe('helloService.greet', () => {
    it('greets the world when no name is given', () => {
        const result = helloService.greet()

        expect(Result.isOk(result) ? result.value.message : result).toBe('Hello, world!')
    })

    it('greets by trimmed name', () => {
        const result = helloService.greet('  Olena ')

        expect(Result.isOk(result) ? result.value.message : result).toBe('Hello, Olena!')
    })

    it('rejects a blank name with a BadRequest error', () => {
        const result = helloService.greet('   ')

        expect(Result.isError(result) ? result.error._tag : result).toBe('BadRequest')
    })
})
```

```bash
cd packages/backend && npx vitest run src/app/features/hello
```

Разом з цим тестом запустіть `src/architecture/layering.spec.ts`: він перевіряє, що шари не порушують правил імпорту (наприклад, контролер не звертається до репозиторію напряму).

## Що ви щойно використали

| Поняття                  | Де в цій вправі                                             | Детальніше                                                             |
| ------------------------ | ----------------------------------------------------------- | ---------------------------------------------------------------------- |
| Контракт у `shared`      | `HelloQuerySchema`, `HelloResponseSchema`                   | [Пакет shared](/shared/), [Валідація](/backend/validation)             |
| Runtime-валідація        | схема `query` маршруту → `422`                              | [Валідація](/backend/validation)                                       |
| `Result` замість `throw` | `Result.ok` / `Result.err(badRequest(...))`                 | [Сервіси](/backend/services)                                           |
| Мапінг помилок           | `mapControllerError` → `400`                                | [Контролери](/backend/controllers)                                     |
| Оголошення маршруту      | `defineRoute({ contract, schemas, handler })` у `routes.ts` | [Маршрутизація](/backend/routing) і [Middleware](/backend/middlewares) |

Чого тут ще немає: бази даних, сесії і захисту маршруту. Усе це додає наступний крок.

::: tip Наступний крок
[Як додати фічу](/backend/adding-a-feature): ресурс `notes` з таблицею, міграцією, репозиторієм, трансформером і маршрутами лише для залогінених.
:::
