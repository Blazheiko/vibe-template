---
sidebar:
    group: first-day
    order: 40
    label: '4. Від запиту до контролера'
---

# Від HTTP-запиту до контролера

Ця сторінка відповідає на питання «звідки контролер бере дані запиту». Вона знадобиться, коли ви пишете свій перший контролер і хочете знати, що вже перевірено до нього, а що ні.

## Коротко: шлях запиту

```text
HTTP-запит → ядро сервера (ліміти, перевірка тіла) → middleware → контролер → сервіс → відповідь
```

- **Ядро сервера** розбирає запит і перевіряє тіло за схемою.
- **[Middleware](/reference/glossary#middleware)** (проміжні функції в ланцюжку маршруту) підключають сесію, перевіряють захист від [CSRF](/reference/glossary#csrf) і вхід користувача.
- **Контролер** отримує один аргумент `context`, у якому все вже розкладено по полях і типізовано, і викликає сервіс.

Шари route → controller → service → repository пояснено на сторінці [Як влаштований бекенд](/guide/how-backend-works). Нижче на одному реальному запиті показано, звідки береться кожне поле `context`. Зворотний шлях, від контролера до відповіді, — на сторінці [Від контролера до HTTP-відповіді](/guide/http-response).

## Приклад запиту

Візьмемо маршрут, у якому є тіло, [cookie](/reference/glossary#cookie) сесії і службові заголовки. Користувач на сторінці акаунта змінює часовий пояс і розмір шрифту:

```http
PATCH /api/account/profile HTTP/1.1
Host: localhost:3000
Origin: http://localhost:5173
Content-Type: application/json
Cookie: uapi=eyJzaWQiOi...
X-CSRF-Token: 7f3c9a...
Sec-Fetch-Site: same-site

{"timeZone": "Europe/Kyiv", "fontSize": 16}
```

Маршрут складається з двох частин. Контракт у пакеті `shared` задає метод, шлях і типи ([contracts/account.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/contracts/account.ts)):

```ts
<!--@include: ../../packages/shared/src/contracts/account.ts#update-profile-->
```

Оголошення в `routes.ts` фічі називає схеми тіла й відповіді і контролер ([features/account/routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/account/routes.ts)):

```ts
<!--@include: ../../packages/backend/src/app/features/account/routes.ts#update-profile-route-->
```

Цей маршрут стоїть у групі `authenticatedGroup` з префіксом `account` і middleware `session_web`, `csrf_guard`; `auth_guard` група додає сама. [http-routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/http-routes.ts) лише підключає групи фіч (детальніше — [Маршрутизація](/backend/routing#схеми-біля-маршруту-и-захищена-група)).

`defineAuthenticatedRoute` бере метод і шлях з контракту, а схему тіла й відповіді — зі `schemas` і кладе їх у поля маршруту `validator` і `ResponseSchema`; далі на сторінці йдеться саме про ці поля.

## З чого складається запит

| Частина запиту                           | У прикладі                    | Для чого                                                                                       |
| ---------------------------------------- | ----------------------------- | ---------------------------------------------------------------------------------------------- |
| **Метод**                                | `PATCH`                       | Що зробити: `GET` — прочитати, `POST` — створити, `PUT`/`PATCH` — змінити, `DELETE` — видалити |
| **Шлях**                                 | `/api/account/profile`        | Який ресурс. `api` — префікс API, `account` — префікс групи, `profile` — шлях маршруту         |
| **Query** (після `?`)                    | немає                         | Фільтри й налаштування, наприклад `?page=2`                                                    |
| **Заголовок `Content-Type`**             | `application/json`            | У якому форматі тіло                                                                           |
| **Заголовок `Cookie`**                   | `uapi=...`                    | Cookie сесії: за нею сервер упізнає користувача                                                |
| **Заголовок `X-CSRF-Token`**             | `7f3c9a...`                   | Токен захисту від CSRF, фронтенд додає його сам                                                |
| **Заголовки `Origin`, `Sec-Fetch-Site`** | адреса фронтенду, `same-site` | Звідки прийшов запит; теж для захисту від CSRF                                                 |
| **Тіло**                                 | `{"timeZone": ...}`           | Дані, які треба зберегти                                                                       |
| **IP-адреса**                            | не в тексті запиту            | Береться з TCP-з'єднання (або з `X-Forwarded-For` за довіреним проксі)                         |

::: tip Назва cookie
Локально cookie сесії називається `uapi`. У production до неї додається префікс `__Host-` (`__Host-uapi`), який браузер дозволяє лише для HTTPS. Див. [Сесії](/backend/auth).
:::

## Схема: як поля потрапляють у `context`

```mermaid
flowchart TD
  subgraph REQ["HTTP-запит"]
    M["Метод PATCH"]
    P["Шлях /api/account/profile"]
    Q["Query ?..."]
    H["Заголовки"]
    C["Cookie: uapi=..."]
    B["Тіло JSON"]
    IP["IP з'єднання"]
  end

  subgraph CORE["Ядро сервера: до middleware"]
    S1["1. Знімок запиту<br/>collectRequestMetadata"]
    S2["2. Rate limit за IP"]
    S3["3. Перевірка query<br/>queryValidator"]
    S4["4. Читання й перевірка тіла<br/>validator"]
  end

  subgraph HD["context.httpData"]
    HM["method: 'patch'"]
    HP["params: {} (у шляху немає :параметрів)"]
    HQ["query: null або типізований об'єкт"]
    HH["headers: Map без cookie"]
    HC["cookies: Map { uapi → ... }"]
    HB["payload: { timeZone: ..., fontSize: 16 }"]
    HI["ip: '127.0.0.1'"]
  end

  subgraph MW["Middleware маршруту"]
    W1["session_web<br/>cookie → context.session, context.auth"]
    W2["csrf_guard<br/>X-CSRF-Token проти токена сесії"]
    W3["auth_guard<br/>немає входу → 401"]
  end

  CTL["Контролер updateProfile(context, userId)"]

  M --> S1
  P --> S1
  Q --> S1
  H --> S1
  C --> S1
  IP --> S1
  S1 --> S2 --> S3 --> S4
  B --> S4
  S1 --> HM & HP & HH & HC & HI
  S3 --> HQ
  S4 --> HB
  HD --> W1 --> W2 --> W3 --> CTL
```

Порядок важливий: дешеві перевірки йдуть першими. Rate limit спрацьовує до читання тіла, щоб сервер не витрачав пам'ять на запити, які все одно буде відхилено. Query перевіряється до тіла з тієї ж причини.

## Крок за кроком

### 1. Знімок запиту

Об'єкт запиту uWebSockets.js живе лише до першого `await`, тому ядро одразу синхронно копіює з нього все потрібне (`collectRequestMetadata` у [server.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/server.ts)):

- **заголовки** → `Map`, ключі в нижньому регістрі (`content-type`, `x-csrf-token`). Заголовок з некоректною назвою чи значенням пропускається із записом у лог. Заголовок `Cookie` сюди **не** потрапляє, щоб секрети сесії випадково не опинилися в логах;
- **cookie** → окрема `Map` `cookies`;
- **параметри шляху** (частини шляху на кшталт `:id` у `/account/sessions/:id`) → об'єкт `params`. Значення перевіряються за довжиною й набором символів; некоректне дає `400`. У нашого маршруту параметрів немає, тому `params` — порожній об'єкт;
- **IP** → з з'єднання, або з `X-Forwarded-For`, якщо запит прийшов через довірений проксі ([Trust proxy](/backend/security#trust-proxy-і-визначення-ip)).

### 2. Rate limit

Спершу загальний ліміт на IP, потім ліміт маршруту, якщо він заданий. Перевищення — `429`, далі запит не йде.

### 3. Query

Якщо в маршруті є `queryValidator`, рядок після `?` перевіряється схемою, а в `httpData.query` кладеться вже типізований об'єкт. Якщо схеми немає, `query` дорівнює `null`: прочитати параметр «на вдачу» не вийде, TypeScript не дасть. Приклад з query — у [Першому маршруті](/guide/first-endpoint).

### 4. Тіло

Тіло читається лише для `POST`, `PUT` і `PATCH`. Ядро перевіряє розмір і `Content-Type`, розбирає JSON і проганяє результат через `validator` маршруту — arktype-схему з пакета `shared`:

Схема тіла цього маршруту ([update-profile.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/schemas/account/update-profile.ts)):

```ts
<!--@include: ../../packages/shared/src/schemas/account/update-profile.ts-->
```

`'+': 'reject'` означає, що невідоме поле — помилка, а `.narrow(...)` вимагає хоча б одне поле. Якщо тіло не відповідає схемі (наприклад, `"fontSize": 99` або зайве поле `"role": "admin"`), сервер відповідає `422 validation_failed`, і контролер **не викликається**. Тому в контролері `payload` уже гарантовано правильної форми.

### 5. Створення контексту

З усього зібраного ядро будує `httpData` і загортає його в `context` ([http-context.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/context/http-context.ts)). Для нашого запиту `httpData` виглядає так:

```ts
{
    method: 'patch',
    allowInRecovery: false,           // службові прапорці маршруту
    sessionBootstrap: false,
    ip: '127.0.0.1',
    params: {},                       // у шляху немає :параметрів
    query: null,                      // у маршруту немає queryValidator
    payload: { timeZone: 'Europe/Kyiv', fontSize: 16 },
    headers: Map {
        'host' => 'localhost:3000',
        'origin' => 'http://localhost:5173',
        'content-type' => 'application/json',
        'x-csrf-token' => '7f3c9a...',
        'sec-fetch-site' => 'same-site',
    },
    cookies: Map { 'uapi' => 'eyJzaWQiOi...' },
    contentType: 'application/json',
    isJson: true,
    files: null,                      // файли бувають лише в multipart/form-data
    hasFile: (name) => false,
}
```

Повний тип — `HttpData` у [vendor/types/types.d.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/types/types.d.ts); заповнює його ядро в [server.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/server.ts).

Решта полів `context`:

| Поле           | Що це                                                                   |
| -------------- | ----------------------------------------------------------------------- |
| `requestId`    | Унікальний id запиту, є в кожному записі логу                           |
| `logger`       | Логер, який сам додає `requestId` (а після входу — `userId`)            |
| `responseData` | Куди middleware й контролер пишуть статус, заголовки й cookie відповіді |
| `session`      | Поки що «порожня» сесія; заповнить middleware `session_web`             |
| `auth`         | Поки що «ніхто не увійшов»; теж заповнить `session_web`                 |
| `signal`       | `AbortSignal`, який спрацьовує, якщо клієнт закрив з'єднання            |

### 6. Middleware

Middleware виконуються по черзі: спершу ті, що задані для групи, потім ті, що для маршруту. Кожен може зупинити запит, не викликавши `next()`.

1. **`session_web`** бере з `httpData.cookies` cookie `uapi`, знаходить сесію в Redis і заповнює `context.session` та `context.auth`. Після цього `context.auth.getUserId()` повертає id користувача.
2. **`csrf_guard`** для методів, що змінюють дані, звіряє `Sec-Fetch-Site`, `Origin` і заголовок `X-CSRF-Token` з токеном, збереженим у сесії. Детальніше — [CSRF простими словами](/guide/csrf).
3. **`auth_guard`** перевіряє `context.auth.check()`. Якщо користувач не увійшов, відповідь `401`, і контролер не викликається.

### 7. Контролер

Нарешті контролер отримує готовий `context` і id користувача ([account-controller.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/account/account-controller.ts)):

```ts
<!--@include: ../../packages/backend/src/app/features/account/account-controller.ts#update-profile-->
```

Що тут відбувається:

- **`userId: UserId`** — другий аргумент. Його передає `defineAuthenticatedRoute`: він бере id з `context.auth` і, якщо входу немає, сам відповідає `401`. Тому контролер не перевіряє вхід.
- **`HttpContext<UpdateProfileInput>`** — перший параметр типу описує тіло. Тому `getTypedPayload(context)` повертає `{ name?: string; timeZone?: string | null; ... }`, і звернення до неіснуючого поля — помилка компіляції. Другий параметр (за потреби) описує query, третій — `params` (`ParamsOf` контракту).
- **`params` завжди рядки.** У маршруті з `/:id` значення приходить як `'42'`; контролер сам перетворює його на id (наприклад, `UserId.parse`) і вважає нечисловий id «не знайденим».
- **Контролер не знає про HTTP-деталі.** Він не парсить JSON, не читає cookie й не перевіряє CSRF: усе це вже зроблено. Його робота — дістати дані з `context`, викликати сервіс і перетворити результат на відповідь.

Повернений об'єкт ядро перевіряє за `ResponseSchema` маршруту і відправляє клієнту як JSON. Як це відбувається — [Від контролера до HTTP-відповіді](/guide/http-response).

## Де що шукати в `context`

| Хочу дізнатися              | Звідки взяти                                                                          |
| --------------------------- | ------------------------------------------------------------------------------------- |
| Id з адреси (`/:id`)        | `context.httpData.params.id` (рядок; тип — `ParamsOf` контракту)                      |
| Параметр після `?`          | `context.httpData.query.name` (лише якщо є `queryValidator`)                          |
| Дані з тіла                 | `getTypedPayload(context)` (лише якщо є `validator`)                                  |
| Хто увійшов                 | аргумент `userId` (маршрут `defineAuthenticatedRoute`) або `context.auth.getUserId()` |
| Заголовок                   | `context.httpData.headers.get('назва-в-нижньому-регістрі')`                           |
| Завантажений файл           | `context.httpData.files` (запит `multipart/form-data`)                                |
| Встановити статус чи cookie | `context.responseData.status`, `context.responseData.setCookie(...)`                  |
| Записати в лог              | `context.logger.info(...)`                                                            |

## Що далі

- [Від контролера до HTTP-відповіді](/guide/http-response) — зворотний шлях: як повернений контролером об'єкт стає відповіддю.
- [Перший маршрут](/guide/first-endpoint) — додайте власний маршрут з query-параметром і пройдіть цей шлях самі.
- [Життєвий цикл запиту](/backend/request-lifecycle) — та сама тема для досвідчених: ліміти тіла, обробка помилок, WebSocket.
- [Middleware](/backend/middlewares) і [Валідація](/backend/validation) — як написати свій middleware і схему.
