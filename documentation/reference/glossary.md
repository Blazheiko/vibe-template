---
sidebar:
    group: reference
    order: 40
---

# Глосарій

Терміни, які трапляються в коді та в цій документації. Назви термінів коду залишено англійською, як у коді. Список термінів проєкту — файл [`GLOSSARY.md`](https://github.com/Blazheiko/vibe-template/blob/main/GLOSSARY.md) у корені репозиторію: ця сторінка йде за ним (мова продукту й назви будови бекенду) і пояснює ці терміни для початківця з посиланнями на код. Новий термін спершу додають у `GLOSSARY.md`, потім сюди, в обидві локалі.

Сторінка має три частини. **Базові поняття** пояснюють загальні терміни веброзробки й шаблону простою мовою, з прикладами. **Мова продукту** — назви частин застосунку, які бачить користувач. **Терміни шаблону** описують назви з коду цього репозиторію.

## Базові поняття

### Endpoint

Адреса на сервері, за якою можна щось зробити: отримати дані, створити запис. Складається з HTTP-методу і шляху, наприклад `GET /api/main/init`. У коді шаблону endpoint оголошується як маршрут через `defineRoute({ contract, handler })` з контрактом у `shared/contracts` (див. [Перший маршрут](/guide/first-endpoint)).

### HTTP-метод

Дієслово запиту, що каже серверу, яку дію виконати. `GET` — прочитати, `POST` — створити або виконати дію, `PUT`/`PATCH` — змінити, `DELETE` — видалити. У шаблоні від методу залежить, чи читається тіло запиту (лише `POST`, `PUT`, `PATCH`) і чи потрібен CSRF-токен (`POST`, `PUT`, `PATCH`, `DELETE`).

### Статус-код

Тризначне число у відповіді, яке коротко каже, чим закінчився запит. `200` — успіх, `401` — ви не увійшли, `403` — заборонено, `404` — не знайдено, `422` — дані не пройшли перевірку, `500` — помилка на сервері. Відповіді з помилкою в шаблоні також мають поле `code`, наприклад `"code":"validation_failed"`.

### JSON

Текстовий формат даних, з яким працює API шаблону: `{"status":"ok","message":"Hello, world!"}`. І запити з тілом, і відповіді передаються в JSON.

### Header (заголовок)

Додаткова інформація до запиту чи відповіді у форматі `назва: значення`. Наприклад, `content-type: application/json` каже, що тіло — JSON, а `x-csrf-token` несе CSRF-токен. Заголовки відповіді шаблону також вмикають захист у браузері (`content-security-policy`, `x-frame-options`).

### Cookie

Невеликий запис, який сервер просить браузер зберегти (заголовок `Set-Cookie`) і який браузер потім сам додає до кожного запиту на цей сайт. У шаблоні cookie `uapi` містить підписаний ідентифікатор сесії. Вона має прапорець `HttpOnly`, тож JavaScript на сторінці її не бачить.

### CSRF

Cross-Site Request Forgery, «підробка міжсайтового запиту»: чужий сайт змушує браузер надіслати на ваш сайт запит, що змінює дані, і браузер сам додає до нього cookie сесії. Шаблон захищається від цього `SameSite`-cookie, перевірками `Sec-Fetch-Site` і `Origin` та CSRF-токеном у заголовку `x-csrf-token`. Простими словами — [CSRF простими словами](/guide/csrf).

### Payload / тіло запиту

Дані, які клієнт надсилає разом із запитом, зазвичай у JSON: `{"title":"Купити молоко"}`. У `GET` тіла немає, параметри передаються в query.

### Query-параметри

Частина адреси після `?`: у `/api/hello?name=Olena` параметр `name` дорівнює `Olena`. Маршрут описує допустимі параметри через `queryValidator`.

### Сесія

Спосіб «пам'ятати» користувача між запитами. Після входу сервер створює запис у Redis і дає браузеру cookie з його ідентифікатором. Кожен наступний запит з цією cookie сервер упізнає як ваш. Вихід видаляє запис, і cookie більше нічого не відкриває.

### Автентифікація і авторизація

**Автентифікація** відповідає на питання «хто ви?»: вхід за паролем, SMS-кодом або через Google. **Авторизація** — «що вам можна?»: наприклад, сторінки адмінки відкриваються лише ролям із потрібним дозволом. У шаблоні першу перевіряє middleware `auth_guard` (є сесія з користувачем), другу — `can:<дозвіл>` (роль користувача має цей дозвіл, див. [Ролі та можливості](/reference/roles-capabilities)).

### Middleware

Функція, яка виконується перед вашим обробником і може зупинити запит. Як охоронець на вході: перевірив сесію або CSRF-токен і або пропустив далі, або відповів помилкою. У маршрутах шаблону middleware перелічені за назвою: `['session_web', 'csrf_guard', 'auth_guard']`.

### Runtime-валідація

Перевірка даних під час роботи програми. TypeScript перевіряє типи лише під час компіляції, а дані від клієнта приходять пізніше і можуть бути будь-якими. Тому вхідні дані перевіряються схемою arktype при кожному запиті. Некоректний запит отримує `422` і не доходить до вашого коду (див. [Валідація](/backend/validation)).

### Єдине джерело істини

Принцип: кожен факт про систему описано в одному місці, а все інше з нього виводиться. У шаблоні контракт API — це arktype-схема в `shared`, а структура БД — Drizzle-схема в `schema.ts`. Якщо змінити опис, зміниться і перевірка, і тип, тож копії не розходяться (див. [Звідки беруться типи](/guide/how-backend-works#звідки-беруться-типи-єдине-джерело-істини)).

### Виведення типів

Коли TypeScript-тип не пишуть вручну, а отримують з іншого опису. `typeof LoginInputSchema.infer` дає тип зі схеми arktype, `InferSelectModel<typeof users>` — тип рядка з таблиці Drizzle.

### ORM

Бібліотека, яка дає працювати з базою даних через код мови програмування замість ручного SQL. Шаблон використовує Drizzle ORM: таблиці описано в TypeScript, а запити на кшталт `db.select().from(notes)` типізовані.

### Міграція

Файл зі змінами структури бази даних (створити таблицю, додати колонку), який застосовується один раз і по порядку. У шаблоні міграції генерує `pnpm --filter backend db:generate` зі змін у `schema.ts`, а застосовує `db:migrate`. Так база на кожній машині має однакову структуру.

### WebSocket

Постійне з'єднання між браузером і сервером, через яке обидві сторони можуть надсилати повідомлення будь-коли. На відміну від HTTP («запитав — отримав відповідь»), сервер сам повідомляє клієнту про події: новий користувач онлайн, частина відповіді AI. Див. [WebSocket](/backend/websocket).

### Redis

Швидке сховище «ключ — значення» в пам'яті, яке шаблон запускає поруч із PostgreSQL. Бекенд тримає в ньому сесії, спільні ліміти запитів, короткочасні токени WebSocket і блокування задач планувальника (див. [Сервіси через Docker Compose](/guide/services#сервіси-через-docker-compose)).

### Throttling

Обмеження кількості спроб: після кількох невдалих входів чи кодів за вікно часу сервер тимчасово відповідає відмовою, тож пароль або код не можна перебирати. У шаблоні такі ліміти для чутливих дій зберігаються в Redis і описані політиками в [`config/throttle-policies.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/throttle-policies.ts) (див. [Обмеження частоти запитів](/backend/security#обмеження-частоти-запитів)).

### CSP

Content Security Policy — заголовок відповіді, який каже браузеру, звідки сторінці можна завантажувати скрипти, стилі й зображення; скрипт, вставлений зловмисником, браузер тоді не виконає. Бекенд ставить цей заголовок на свої HTML-сторінки й відповіді API (див. [Content-Security-Policy](/backend/security#content-security-policy)).

### PWA

Progressive Web App — вебзастосунок, який можна встановити на телефон чи комп'ютер як звичайну програму і який працює через service worker. У шаблоні це модуль `pwa`: service worker і пункт «Install App» у меню; без нього фронтенд лишається звичайним SPA (див. [PWA](/frontend/#pwa)).

### Presence

Облік того, хто з користувачів зараз онлайн, тобто має відкрите з'єднання WebSocket. [`ws-presence-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/realtime/ws-presence-service.ts) на підключенні й відключенні оновлює онлайн-стан і розсилає події `admin_user_online_upsert` / `admin_user_online_remove` в адмін-канал (див. [WebSocket](/backend/websocket#що-відстежується)).

### TOTP / код автентифікатора

Одноразовий шестизначний код із застосунку-автентифікатора (Google Authenticator, 1Password тощо), що змінюється кожні 30 секунд. Шаблон просить його другим кроком входу, коли користувач увімкнув двоетапний вхід (див. [Двоетапний вхід](/backend/mfa#другии-крок-входу)).

### Passkey

Вхід без пароля: ключ зберігається на пристрої (у телефоні, ноутбуці чи апаратному ключі), а користувач підтверджує вхід відбитком, обличчям чи PIN-кодом пристрою. У шаблоні passkey — один із факторів двоетапного входу, побудований на WebAuthn (див. [Passkeys](/backend/mfa#passkeys)).

### Step-up

Повторне підтвердження перед чутливою дією: навіть якщо ви вже увійшли, сервер просить свіжий пароль, код TOTP або passkey, якщо останнє підтвердження було давніше за `AUTH_REAUTH_WINDOW_SECONDS` (типово 300 с). Сервер відповідає `403` з `reason: 'reauth_required'`, а фронтенд показує діалог і повторює запит (див. [Повторне підтвердження](/backend/mfa#повторне-підтвердження-step-up)).

### Модуль

Необов'язкова частина шаблону (`ai`, `support`, `oauth`, `push`, `pwa`, `sentry`, `themes`), яку новий проєкт може не брати. Усе, що належить модулю, перелічує його маніфест `modules/<назва>/module.json`, тож модуль можна прибрати або [додати пізніше](/guide/template-add) (див. [Маніфести модулів](/backend/modules)).

### Профіль шаблону

Набір модулів, з яким створюється новий проєкт: `base` — без модулів, `full` — з усіма. Профіль вибирають у `make new-project NAME=… PROFILE=base|full`, а перелік модулів кожного профілю лежить у [`modules/profiles.json`](https://github.com/Blazheiko/vibe-template/blob/main/modules/profiles.json) (див. [Профілі](/backend/modules#профілі)). Не плутайте з [профілем користувача](#профіль-користувача).

### Слот

Позначене місце в базовому файлі, куди модуль вставляє свої рядки: коментар-якір `// @module-slot <назва>`, під яким стоять блоки модулів, наприклад `// @module-slot app-start` у `main.ts` фронтенду. Файл зі слотами називають [точкою складання](#терміни-шаблону); прибрати модуль — означає прибрати його блоки зі слотів (див. [Маніфести модулів](/backend/modules#маніфест)).

## Мова продукту

Назви частин застосунку, які бачить користувач. Список узято з [`GLOSSARY.md`](https://github.com/Blazheiko/vibe-template/blob/main/GLOSSARY.md); у текстах інтерфейсу й документації вживайте саме ці слова.

### Акаунт

Обліковий запис користувача, до якого прив'язані його способи входу й профіль (див. [Акаунт і профіль](/backend/account)).

### Профіль користувача

Частина акаунта, яку користувач редагує сам: ім'я, аватар, мова, часовий пояс і налаштування вигляду (див. [Акаунт і профіль](/backend/account)). Не плутайте з [профілем шаблону](#профіль-шаблону).

### Сесія відновлення

Сесія, відкрита кодом відновлення, коли немає доступу до другого фактора; у ній доступне лише відновлення двоетапного входу (див. [Відновлення](/backend/mfa#відновлення)).

### Режим

Світлий, темний або як у системі — яскравість інтерфейсу (див. [Налаштування, мова і часовий пояс](/frontend/#налаштування-мова-і-часовии-пояс)).

### Палітра

Набір акцентних кольорів інтерфейсу: `ocean` (за замовчуванням), а з модулем `themes` ще `mint`, `lavender`, `rose`, `sunset` і `monochrome` ([`shared/src/enums/preferences.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/enums/preferences.ts)).

### Dashboard

Сторінка-огляд (`/dashboard`) з переходами до розділів; на неї потрапляє користувач після входу, якщо вхід не мав власної цільової адреси. Підпис в інтерфейсі: en «Dashboard», uk «Огляд», pl «Przegląd».

### Сторінка акаунта

Сторінка, де користувач керує профілем, способами входу й сесіями (див. [Акаунт і профіль](/backend/account)).

## Терміни шаблону

| Термін                                     | Значення                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Де докладніше                                                     |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| API playground                             | Vue-застосунок для розробників і QA в окремому репозиторії ([Blazheiko/api-playground](https://github.com/Blazheiko/api-playground)). Він завантажує опис маршрутів з `GET /api/doc/routes` і дає вручну викликати HTTP- і WS-маршрути. Працює, коли бекенд віддає `/doc/routes` (`DOC_PAGE=true` і `APP_ENV` `local`, `development` або `dev`)                                                                                                                          | [API Playground](/playground/), [Маршрутизація](/backend/routing) |
| AppResult                                  | `AppResult<T> = ResultType<T, AppError>` з [`app/shared/errors/errors.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/errors/errors.ts). Це результат сервісу, який замість винятку несе або значення, або типізовану помилку. Контролер мапить її в HTTP-статус                                                                                                                                                               | [Сервіси](/backend/services)                                      |
| Точка складання (assembly point)           | Базовий файл, у якому модулі під'єднуються блоками під якорем `// @module-slot <назва>` ([`http-routes.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/http-routes.ts), [`error-reporters.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/start/error-reporters.ts), реєстр задач…); лише тут базовий код імпортує модуль. Див. [Модулі](/backend/modules).                                   |
| Branded type                               | Тип-примітив із фантомною міткою, що розрізняє семантично різні значення. Приклад: `EntityId` — id рядка БД як рядок; `EntityIdSchema = EntityIdStringSchema.brand('EntityId')` у [`ids.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/brands/ids.ts), тож звичайний рядок має пройти схему, перш ніж стати `EntityId`                                                                                                                    | [Shared](/shared/)                                                |
| Ядро (`vendor/`)                           | [`packages/backend/src/vendor/`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/vendor): механізм сервера (HTTP/WS, складання маршрутів, валідація, виконання middleware, сесії, ліміти, логер, рушії планувальника й [черги задач](/backend/queue)). Не імпортує нічого з `app/`, а потрібне отримує через свої вхідні виклики (`initServer`, `registerErrorReporters`); див. [межу](/backend/architecture#межа-vendor-app).                 |
| CSRF                                       | Cross-site request forgery. Захист підключається middleware `csrf_guard` для небезпечних методів (`post`, `put`, `patch`, `delete`) за наявності сесії. За замовчуванням `CSRF_ENFORCE=true`: порушення отримують `403`; `false` лише логує їх                                                                                                                                                                                                                           | [Автентифікація та безпека](/backend/security#csrf)               |
| Synchronizer-token CSRF                    | Модель CSRF, у якій сервер зберігає `csrfToken` (32 байти, base64url) у сесії, а клієнт надсилає його в заголовку `x-csrf-token`. Порівняння виконується через `timingSafeEqual` ([`csrf-guard.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/csrf-guard.ts))                                                                                                                                                                   | [Автентифікація та безпека](/backend/security#csrf)               |
| Курсорна сторінка (keyset cursor)          | Сторінка списку, що починається після останнього рядка попередньої: відповідь `{ items, nextCursor }`, а `nextCursor` — непрозорий текст `v1.<payload>` з тегом списку й ключем останнього рядка ([`keyset.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/db/keyset.ts)). Клієнт зупиняється лише на `nextCursor: null`; зіпсований чи чужий курсор — `400 invalid_cursor` ([Пагінація](/backend/repositories#pagination))  |
| defineRoute / defineWsRoute                | Хелпери оголошення HTTP- і WS-маршрутів: `defineRoute` бере контракт (метод, шлях) і його схеми поруч (`schemas`), `defineWsRoute` — так само WS-контракт і його схеми поруч; обидва з `handler` та описом ([`contract-route.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/contract-route.ts))                                                                                                                                 | [Маршрутизація](/backend/routing)                                 |
| Політика делегування (delegation policy)   | Які ролі власник ролі може і дати, і забрати: `assignableRoles` у `ROLE_DEFINITIONS` ([`shared/access`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/access/index.ts)). `user_admin` — лише `user`, `support_operator`, `kb_editor`; `admin` — усі                                                                                                                                                                                           |
| Embedding                                  | Векторне представлення тексту для пошуку в базі знань. Колонка `embedding` має тип `vector(1536)` у [`schema.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/schema.ts)                                                                                                                                                                                                                                                          | [AI](/backend/ai), [База даних](/backend/database)                |
| Причина помилки (`reason`)                 | Машинний код у тілі помилки поруч із загальним `code` (`invalid_cursor`, `token_mismatch`…). Лише з каталогу [`shared/errors/reasons.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/errors/reasons.ts) (`ErrorReason`, `isErrorReason`); невідомий `reason` вихід транспорту прибирає, а в тестах це падіння. Фронтенд показує за ним власний текст ([Помилки й відповіді](/backend/errors))                                              |
| ETag                                       | Валідатор кешу для статики, яку віддає сервер. Відповідь `304` повертається, коли збігається `If-None-Match`                                                                                                                                                                                                                                                                                                                                                             | [Кешування та ETag](/backend/caching-etag#etag)                   |
| Knowledge base                             | Статті підтримки, якими керує адмін (маршрути `/admin/knowledge-base*`). Вони використовуються в support AI для пошуку за embedding                                                                                                                                                                                                                                                                                                                                      | [AI](/backend/ai#support-ai-і-база-знань)                         |
| Middleware                                 | Функція `(context, next)` у ланцюжку маршруту: `session_web`, `csrf_guard`, `auth_guard`, `can:<дозвіл>` (WS — `ws_can:<дозвіл>`) та ін.                                                                                                                                                                                                                                                                                                                                 | [Маршрутизація](/backend/middlewares)                             |
| Дозвіл (permission)                        | Право на групу маршрутів із закритого каталогу `PERMISSIONS` ([`shared/access`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/access/index.ts)), наприклад `kb.write`, `users.read`. Роль не зберігає дозволів у БД: вони обчислюються з каталогу. Маршрут вимагає дозвіл через `can:<дозвіл>` / `ws_can:<дозвіл>`                                                                                                                            |
| pgvector                                   | Розширення PostgreSQL `vector`, потрібне для колонки embedding модуля `support`. Його встановлює міграція модуля (`CREATE EXTENSION IF NOT EXISTS vector`)                                                                                                                                                                                                                                                                                                               | [База даних](/backend/database)                                   |
| Production-like mode                       | `appConfig.isProductionLike`: `APP_IS_PRODUCTION`, а якщо її не задано, то `APP_ENV`/`NODE_ENV` зі значенням `production`/`prod`. Вмикає `__Host-`-cookie і забороняє fake SMS                                                                                                                                                                                                                                                                                           | [Конфігурація](/backend/configuration#production-like-режим)      |
| Промпти (retained prompt)                  | Збережені системні промпти AI, які адмін редагує і тестує (маршрути `/prompts`). У бекенді терміна «retained prompt» немає (фраза «retained support prompts» є лише в тексті [`AiPolicy.vue`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/views/AiPolicy.vue)): у коді це таблиця `llm_system_prompts` (`llmSystemPrompts` у [`schema.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/schema.ts)) | [AI](/backend/ai#промпти)                                         |
| Задача черги (queue job)                   | Робота «один раз, але надійно», поставлена в таблицю `jobs` через `enqueue(job, payload, { tx })`, за потреби в транзакції даних: worker виконує її з повторами до `maxAttempts`, статуси `pending`, `running`, `done`, `dead`; `sensitive`-payload зашифровано `QUEUE_PAYLOAD_KEYS`. Тип оголошує `defineAppQueueJob` ([Черга задач](/backend/queue))                                                                                                                   |
| Задача планувальника (scheduler job)       | Періодична робота за розкладом (`defineJob`, задачі в [`app/scheduler/jobs`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/scheduler/jobs), рушій `vendor/scheduler`): сама знаходить рядки, що підходять, і виконується щоразу за розкладом під Redis-lease, тож одночасно її виконує лише одна репліка ([Фонові задачі](/backend/scheduler#задачі))                                                                                    |
| Realtime (`app/realtime/`)                 | [`app/realtime/`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/realtime): WebSocket-бік застосунку — координатор, реєстр з'єднань, presence, канал `admin`.                                                                                                                                                                                                                                                                             |
| Repository                                 | Шар доступу до БД через Drizzle, наприклад [`user-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/user/user-repository.ts). Сервіси працюють з таблицями через репозиторії                                                                                                                                                                                                                                          | [Репозиторії](/backend/repositories)                              |
| Роль (role)                                | Одна на користувача, колонка `users.role` (enum `user_role`): `user`, `support_operator`, `kb_editor`, `user_admin`, `admin`. Визначає набір дозволів ([Ролі та можливості](/reference/roles-capabilities))                                                                                                                                                                                                                                                              |
| Session                                    | Стан автентифікованого браузера в Redis. Клієнт тримає його ідентифікатор у HTTP-only cookie ([`config/session.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/session.ts)). Middleware `session_web`                                                                                                                                                                                                                              | [Автентифікація та безпека](/backend/auth#сесіі)                  |
| Спільний код (`app/shared/`)               | [`app/shared/<домен>/`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/shared): код, яким користуються кілька фіч (домени `auth`, `user`, `audit`, `errors`…), шари названо суфіксом файлу, як у фічі.                                                                                                                                                                                                                                    |
| Службова роль (staff role)                 | Роль, що має хоча б один дозвіл (`isStaffRole`), тобто будь-яка, крім `user`. Відкриває адмінку; потребує підтвердженого email (CHECK `users_staff_role_verified_email`)                                                                                                                                                                                                                                                                                                 |
| Support chat                               | Чат користувача з AI-агентом підтримки через WebSocket (WS-маршрути `support_open_chat`, `support_chat`) та HTTP-історія `/support/chat/history`                                                                                                                                                                                                                                                                                                                         | [AI](/backend/ai), [WebSocket](/backend/websocket)                |
| Фабрика тестових даних (test data factory) | `createFactories(import.meta.url)` з [`test-support/factories`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/test-support/factories/index.ts): `makeUser`, `makeAdmin`, `nextEmail`, `nextPhone` для pg-тестів, з унікальними між файлами значеннями; ручний `insert(users)` у pg-тестах — лише зі списку винятків ([Тестування](/backend/testing#фабрики-тестових-даних))                                                                  |
| Transformer                                | Функція серіалізації рядка БД у публічну форму. Наприклад, [`user-transformer.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/user/user-transformer.ts) віддає лише перелічені поля (без `password` і `sessionToken`), а `id` і дати перетворює на рядки                                                                                                                                                                       | [Трансформери](/backend/transformers)                             |
| VAPID                                      | Пара ключів, що ідентифікує сервер для Web Push. Публічний ключ віддається на `GET /push-subscriptions/vapid-public-key`                                                                                                                                                                                                                                                                                                                                                 | [Web Push](/backend/web-push-notification#що-таке-vapid-ключі)    |
| WebSocket token                            | Токен, який повертають `/main/init` та `/main/update-ws-token` (обидва під `auth_guard`). Його зберігають у Redis на 60 с ([`generate-ws-token-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/generate-ws-token-service.ts)), і фронтенд передає його при WS upgrade                                                                                                                                             | [WebSocket](/backend/websocket#отримання-токена-по-http)          |
