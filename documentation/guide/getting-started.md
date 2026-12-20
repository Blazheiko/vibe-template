---
sidebar:
    group: first-day
    order: 20
    label: '2. Швидкий старт'
---

# Швидкий старт

Створимо власний застосунок `acme` і запустимо його на комп’ютері. Наприкінці ви зможете відкрити сайт і ввійти під демонстраційним обліковим записом.

## Передумови

Встановіть Git, Make, [Node.js 24.22.2](https://github.com/Blazheiko/vibe-template/blob/main/.nvmrc), pnpm 9 або новішу версію та Docker з Compose. Запустіть Docker. Він завантажить PostgreSQL і Redis під час першого запуску. На Windows скористайтеся [WSL2](/reference/make#windows).

Якщо у вас немає Make, відкрийте [запуск через pnpm](/guide/pnpm). Там є вся послідовність команд.

## 1. Створіть власний застосунок

Якщо ви вже натиснули **Use this template** на GitHub, скористайтеся [інструкцією для копії з GitHub](/guide/new-project#з-«use-this-template»-github). В інших випадках виконайте кроки нижче.

**Підготуйте шаблон.** Якщо він уже є на комп’ютері, відкрийте його папку в терміналі й пропустіть наступні дві команди. Інакше перейдіть у папку, де зберігаєте проєкти, і завантажте шаблон один раз.

```bash
git clone https://github.com/Blazheiko/vibe-template.git
cd vibe-template
```

**Створіть проєкт.** У папці `vibe-template` виконайте команди нижче. Якщо користуєтеся nvm, спочатку виконайте `nvm use`. Профіль `base` містить основні функції без додаткових модулів. Їх можна [додати пізніше](/guide/template-add) або вибрати `PROFILE=full`, щоб отримати всі одразу. Можете замінити `acme` на свою назву в обох командах, де вона трапляється.

```bash
make install
make new-project NAME=acme PROFILE=base
cd ../acme
```

**Що має з'явитися:** наприкінці `make new-project` друкує

```text
Created /…/acme
  profile base, modules: none
  …
  packages/backend/.env: new APP_KEY, MFA_ENCRYPTION_KEYS, QUEUE_PAYLOAD_KEYS and QUEUE_DEDUPE_KEY; demo accounts:
    admin  admin@example.com  <пароль>
    user   user@example.com  <пароль>

Next: cd into it, then make setup, make services-up, make db-create db-migrate,
make db-seed ARGS=--demo and make dev (documentation/en/guide/new-project.md).
```

Тепер поруч є дві папки. `vibe-template` можна використати для наступного проєкту. **Усі подальші команди виконуйте в `acme`**. Там уже є власний файл `packages/backend/.env`.

**Запустіть застосунок.**

```bash
make first-run
make dev
```

`make first-run` встановлює залежності нового проєкту, запускає сервіси, створює базу даних і демонстраційні облікові записи. Він виконує кроки, які `make new-project` друкує наприкінці (`make setup`, `make services-up`, `make db-create db-migrate`, `make db-seed ARGS=--demo`), тож вводити їх по одному не потрібно.

**Що має з'явитися після `make first-run`:** звіт сіду і підказка

```text
admin: inserted
admin TOTP: inserted (generated)
  secret:  <base32-секрет>
  otpauth: otpauth://totp/…
user: inserted

Ready. Start the app with: make dev (SPA http://localhost:5173, landing http://localhost:5175)
Demo accounts: SEED_* in packages/backend/.env. Mail, S3, AI and more: .env.optional.example
```

Збережіть рядок `secret` (або `otpauth`): демо-адмін входить з другим кроком — кодом із застосунку-автентифікатора (TOTP, одноразовий 6-значний код, що змінюється кожні 30 секунд). Додайте секрет у будь-який такий застосунок (Google Authenticator, 1Password, Aegis). Демо-користувач входить лише паролем. Чому так — [Двоетапний вхід (MFA)](/backend/mfa).

**Що має з'явитися після `make dev`:** у лозі бекенду рядки `Listening http://0.0.0.0:3000` і `start success`, у лозі Vite — `Local: http://localhost:5173/`. Тоді відкрийте `http://localhost:5173`. Залиште термінал відкритим.

**Бачите сторінку входу?** Перейдіть до [кроку 5](#_5-перевірка-health) у другому терміналі або одразу [увійдіть у застосунок](#увіити). Кроки 2–4 пояснюють, як виконати підготовку й запуск вручну. Повторювати їх зараз не потрібно.

## 2. Файл `.env` для backend

Якщо виконуєте кроки вручну, після `cd ../acme` запустіть `make setup`. Команда перевірить інструменти (рядки `ok` від `make doctor`), встановить залежності й збере спільний пакет. Наявний файл `packages/backend/.env` залишиться без змін: у виводі буде `… .env already exists, left as is`.

Генератор уже записав у цей файл ключі застосунку й паролі демонстраційних користувачів. Для першого запуску з Docker залиште готові значення. Нижче наведено приклад для орієнтації. Не копіюйте позначки в кутових дужках поверх своїх паролів. Додаткові параметри зібрано в [`.env.optional.example`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/.env.optional.example).

```dotenv
APP_KEY=<random-string-at-least-32-chars>

PGSQL_HOST=127.0.0.1
PGSQL_PORT=5432
PGSQL_USER=postgres
PGSQL_PASSWORD=<your-pg-password>
PGSQL_DB_NAME=acme

REDIS_HOST=127.0.0.1
REDIS_PORT=6379
REDIS_PASSWORD=<your-redis-password>

# хост і порт, за якими браузер підключається до WebSocket
DOMAIN=127.0.0.1:3000

# demo-акаунти для першого входу (див. крок 3)
SEED_ADMIN_EMAIL=admin@example.com
SEED_ADMIN_PASSWORD=<admin-password-8-32-chars>
SEED_USER_EMAIL=user@example.com
SEED_USER_PASSWORD=<user-password-8-32-chars>

```

Пояснення:

- **База даних** читається лише зі змінних `PGSQL_*` ([config/database.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/database.ts)); ті самі значення бере drizzle-kit ([`drizzle.config.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/drizzle.config.ts)). Незадані змінні отримують defaults `127.0.0.1:5432`, `postgres`, база `acme`.
- **Redis**: `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`, `REDIS_PREFIX` ([config/redis.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/redis.ts)). Якщо Redis запущено без пароля, залиште `REDIS_PASSWORD` порожнім.
- **`SERVE_STATIC`** (за замовчуванням `false`): у dev фронтенд віддає Vite. `true` потрібне лише тоді, коли в `packages/backend/public` лежить зібраний фронтенд; без цього каталогу сервер пише попередження і стартує без статики.
- **`DOMAIN`** разом з портом: фронтенд підключається до WebSocket за адресою `ws://<DOMAIN>/api/websocket`. Без порту браузер піде на порт 80, вхід працюватиме, але в шапці буде статус **Disconnected** і real-time функції не працюватимуть.
- **`SEED_*`** — логіни й паролі demo-акаунтів, які створить `db:seed --demo`. Пароль має бути від 8 до 32 символів (як у формі входу). Це локальні тестові значення, не використовуйте їх деінде.
- **`APP_KEY`** потрібен для хешування OTP, коли ввімкнено phone-auth (мінімум 32 символи, див. [validate-runtime-config.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/start/validate-runtime-config.ts)). Із `AUTH_PHONE_ENABLED=false` сервер стартує і без нього, але краще задати його одразу.

Повний перелік змінних з defaults наведено на сторінці [Конфігурація](/backend/configuration).

### Сервіси та інтеграції

Застосунку потрібні PostgreSQL і Redis. `make first-run` запускає їх у Docker; далі `make services-up` запускає їх знову, а `make services-down` зупиняє (дані лишаються). Порти, необов’язкові сервіси (S3, Mailpit), запуск усього застосунку в контейнерах і таблицю інтеграцій, які можна налаштувати пізніше, описано на сторінці [Сервіси й Docker Compose](/guide/services).

## 3. База даних

Якщо ви вже виконали `make first-run`, база й демоакаунти готові. Для ручного налаштування дочекайтеся завершення `make services-up` і виконайте в папці застосунку:

```bash
make db-create          # створює базу з назвою PGSQL_DB_NAME
make db-migrate         # створює таблиці та застосовує зміни схеми
make db-seed ARGS=--demo  # додає облікові записи для кроку 6
```

**Що має з'явитися:** `make db-create` друкує `Database "acme" created successfully.`, а `make db-seed ARGS=--demo` — той самий звіт, що й `make first-run` вище (`admin: inserted`, `admin TOTP: …`, `user: inserted`). Повідомлення `Database "acme" already exists.` означає, що база вже є. Продовжуйте з `make db-migrate`. Докладніше про [міграції та початкові дані](/backend/database).

## 4. Запуск

```bash
make dev
```

[Скрипт запуску](https://github.com/Blazheiko/vibe-template/blob/main/package.json) автоматично збирає `shared` і бекенд, а потім запускає три сервери. Коли змінюєте [спільний код](/guide/project-structure) у `packages/shared/src`, достатньо зберегти файл. Усі три сервери читають вихідний код напряму.

**Наступного разу** виконайте `make services-up`, якщо сервіси Docker зупинено, а потім `make dev`. Щоб зупинити сервери розробки, натисніть Ctrl+C.

**Після оновлення коду** (`git pull`) перед `make dev` виконайте `pnpm install`, `make env` (у наявний `.env` додає лише ключі черги, яких бракує; решту не чіпає) і `make db-migrate` (нові міграції, наприклад таблиця `jobs` [черги задач](/backend/queue)). Без ключів сервер не стартує, а без міграції кожна постановка задачі падає й листи не йдуть.

| Сервіс                     | URL                                                                                                                                                                                                                                              | Джерело                                                                                                  |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| Backend (HTTP + WebSocket) | `http://localhost:3000` (`PORT`, `HOST=0.0.0.0`)                                                                                                                                                                                                 | [config/app.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/app.ts) |
| Frontend (Vite)            | `http://localhost:5173`; `/api` (разом із WebSocket `/api/websocket`) проксюється на `127.0.0.1:3000`; префікс і порт Vite бере з `API_PATH_PREFIX` і `PORT` бекенда ([одне джерело](/backend/configuration#одне-джерело-адреси-и-префікса-api)) | [vite.config.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/vite.config.ts)  |
| Лендінг (Vite)             | `http://localhost:5175`; кнопки ведуть на `FRONTEND_URL` (`http://localhost:5173`), власна адреса — `LANDING_URL` з `.env` ([Лендінг](/landing/))                                                                                                | [vite.config.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/landing/vite.config.ts)   |

У лозі backend має з'явитися рядок `Listening http://0.0.0.0:3000`, а у Vite рядок `Local: http://localhost:5173/`.

Пакети можна запускати й окремо: `make dev-backend` / `make dev-frontend` / `make dev-landing` (див. [Команди make](/reference/make)).

### Коли збирати `shared`

- **Перше встановлення:** `make first-run` (через `make setup`) збирає пакет один раз.
- **Щоденна робота:** збирати вручну не потрібно. `make dev` збирає його перед запуском серверів, а потім сервери читають `packages/shared/src` напряму, тож достатньо зберегти файл.
- **Перевірки й продакшен:** `typecheck` і `lint` самі збирають `packages/shared/dist`. `make build-shared` запускайте самі лише перед `vite build` або іншою командою, що читає `dist/`. Продакшен-збірки й Docker використовують `dist/`. Див. [Структура проєкту](/guide/project-structure).

## 5. Перевірка health

Маршрут `GET /ping` оголошено у фічі `health` ([features/health/routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/health/routes.ts)); [http-routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/http-routes.ts) лише підключає його групу. HTTP-маршрути мають префікс `API_PATH_PREFIX`, за замовчуванням `api`:

```bash
curl -i http://127.0.0.1:3000/api/ping
```

```text
HTTP/1.1 200 OK
content-type: application/json
...
{"status":"ok"}
```

Через Vite-проксі той самий запит працює на `http://localhost:5173/api/ping`.

## 6. Перший сценарій: від входу до виходу

`/api/ping` показує, що сервер живий. Тепер пройдіть шлях звичайного користувача, щоб побачити, що вже вміє шаблон. Потрібні demo-акаунти з кроку 3 (`db:seed --demo`).

### Увійти

Відкрийте `http://localhost:5173`, натисніть **Sign In** і введіть `SEED_ADMIN_EMAIL` та `SEED_ADMIN_PASSWORD` з вашого `.env`. Після пароля форма просить **Authenticator code**: введіть 6-значний код із застосунку-автентифікатора, куди ви додали секрет з виводу сіду. Без застосунку увійдіть як демо-користувач (`SEED_USER_EMAIL`, `SEED_USER_PASSWORD`): він бачить те саме, крім адмінки.

![Форма входу](/screenshots/login.jpg)

**Очікуваний результат:** відкривається Dashboard (`/dashboard`, в українському інтерфейсі «Огляд»): привітання, картки «Акаунт», «Безпека» (активні сесії, застосунок автентифікації й ключі доступу), «Сповіщення» з лічильником непрочитаних і, за наявності модуля `support`, «Підтримка», а для адміністратора ще картка адмінки з її сторінками. Статус з'єднання в шапці з'являється лише тоді, коли WebSocket-з'єднання перепідключається або втрачене.

![Dashboard після входу](/screenshots/dashboard.jpg)

Картка «Акаунт» або пункт меню «Мій акаунт» відкриває сторінку акаунта. На ній уже працюють зміна пароля, прив'язка телефону й email, режим і палітра та розмір шрифту. Аватар завантажується, якщо налаштовано S3 (див. таблицю вище).

### Подивитися запити в DevTools

Відкрийте DevTools → **Network** і оновіть сторінку.

| Що знайти                    | Що там побачити                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `POST /api/auth/login`       | Тіло запиту з `identifier` (email або телефон) і паролем. Для демо-користувача відповідь `{"status":"success","user":{...},"wsUrl":...,"wsToken":...,"csrfToken":...}` і [заголовок](/reference/glossary#header-заголовок) `Set-Cookie: uapi=...; HttpOnly; SameSite=Lax`. Для адміна з TOTP — `{"status":"mfa_required","methods":["totp",...]}`: сесію створює другий запит, `POST /api/auth/mfa/verify` з кодом |
| `GET /api/main/init`         | Запит при кожному завантаженні застосунку. Cookie `uapi` браузер надсилає сам. Відповідь — дані користувача, `wsUrl`, `wsToken`, новий `csrfToken`                                                                                                                                                                                                                                                                 |
| `websocket` (фільтр **WS**)  | З'єднання `ws://127.0.0.1:3000/api/websocket` зі статусом `101`. На вкладці **Messages** видно повідомлення, якими обмінюються клієнт і сервер                                                                                                                                                                                                                                                                     |
| будь-який `POST` після входу | Заголовок `x-csrf-token` — фронтенд додає його сам                                                                                                                                                                                                                                                                                                                                                                 |

Відповідь `GET /api/main/init` для залогіненого користувача (токени скорочено):

```json
{
    "status": "ok",
    "csrfToken": "<…>",
    "user": {
        "id": "1",
        "name": "Admin",
        "email": "admin@example.com",
        "phone": null,
        "emailVerified": true,
        "emailVerifiedAt": "2026-10-25T15:05:42.229Z",
        "avatar": null,
        "role": "admin",
        "createdAt": "2026-10-25T17:05:42.143Z",
        "updatedAt": "2026-10-25T17:05:42.143Z",
        "preferences": {
            "locale": null,
            "timeZone": null,
            "theme": null,
            "colorTheme": null,
            "fontSize": null
        },
        "revision": "0"
    },
    "wsUrl": "ws://127.0.0.1:3000/api/websocket",
    "wsToken": "<…>",
    "storage": {
        "cdnUrl": "",
        "s3Prefix": "app",
        "s3StaticDataPrefix": "public",
        "s3DynamicDataPrefix": "uploads"
    }
}
```

`user` у відповіді `POST /api/auth/login` має ту саму форму, без `preferences` і `revision`, а `email` у ньому `null` для акаунта лише з телефоном (тут — `""`).

Що тут відбувається, пояснено на сторінці [Як влаштований бекенд](/guide/how-backend-works#як-працюють-сесіі).

### Відкрити адмінку

Demo-адмін має роль `admin`, тому йому доступна адмін-панель: відкрийте `http://localhost:5173/admin/user-online`.

**Очікуваний результат:** у списку **User Online** є ви. Відкрийте застосунок в іншому браузері (або вікні інкогніто) і увійдіть як `SEED_USER_EMAIL`: у списку з'явиться **Demo User** без оновлення сторінки, бо адмінка отримує подію через WebSocket.

![Користувачі онлайн в адмінці](/screenshots/admin-online.jpg)

### Вийти

Натисніть меню (☰) праворуч у шапці → **Logout**.

**Очікуваний результат:** відкривається форма входу. Запит `GET /api/main/init` тепер повертає `401`:

```json
{
    "status": "error",
    "code": "unauthorized",
    "message": "Session expired or not found",
    "csrfToken": "<…>"
}
```

Сесію видалено з Redis, тож стара [cookie](/reference/glossary#cookie) більше нічого не відкриває.

### Те саме через curl

Цей сценарій можна пройти без браузера. Cookie зберігаються у файлі `cookies.txt`, а CSRF-токен береться з відповіді `init`. Токен потрібен навіть для входу: `init` спершу створює гостьову сесію, і запит входу має прийти з її токеном. Браузер сам додає до `POST` заголовок `Origin`, а curl — ні, тому його треба передати явно: без нього сервер відповість `403` ([чому так](/guide/csrf)).

```bash
B=http://127.0.0.1:3000/api
# Origin фронтенду: у dev сервер довіряє origin з APP_URL і FRONTEND_URL
O='origin: http://localhost:5173'

# 0. гостьова сесія і CSRF-токен: POST без токена сервер відхилить
CSRF=$(curl -s -c cookies.txt -b cookies.txt $B/main/init | sed -E 's/.*"csrfToken":"([^"]+)".*/\1/')

# 1. вхід: сервер ставить cookie сесії
curl -s -c cookies.txt -b cookies.txt -H "$O" -H 'content-type: application/json' -H "x-csrf-token: $CSRF" \
  -d '{"identifier":"user@example.com","password":"<user-password>"}' $B/auth/login

# 2. хто я: cookie йде автоматично
curl -s -b cookies.txt $B/main/init

# 3. вихід: після входу токен новий, беремо його знову з init
CSRF=$(curl -s -b cookies.txt -c cookies.txt $B/main/init | sed -E 's/.*"csrfToken":"([^"]+)".*/\1/')
curl -s -b cookies.txt -c cookies.txt -X POST -H "$O" -H "x-csrf-token: $CSRF" $B/auth/logout

# 4. після виходу: 401
curl -s -o /dev/null -w '%{http_code}\n' -b cookies.txt $B/main/init
```

**Що має з'явитися:** крок 1 відповідає JSON з `"status":"success"`, крок 2 — даними користувача (`"status":"ok"`), крок 4 друкує `401`.

Тіло входу описує схема [`login.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/schemas/auth/login.ts): `identifier` — email або телефон, `password` — пароль. Невідомі поля схема відхиляє: з невідомим полем, наприклад `email`, сервер відповість `422 validation_failed`.

## Усунення проблем

| Симптом                                                                                                                                   | Причина та рішення                                                                                                                                                                                                                                                                                               |
| ----------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| У лозі `SERVE_STATIC=true, but the static directory is missing`, сторінки на `:3000` не віддаються                                        | Увімкнено `SERVE_STATIC=true`, а каталогу `packages/backend/public` немає ([static-server.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/static-server.ts)). API працює. Встановіть `SERVE_STATIC=false` або зберіть фронтенд у `packages/backend/public`.           |
| `db:migrate` зупиняється з `support module: the PostgreSQL server has no pgvector extension` або `… may not install the vector extension` | Лише з модулем `support`. У PostgreSQL немає pgvector (візьміть образ `pgvector/pgvector`, `POSTGRES_IMAGE`) або роль не може встановити розширення (адміністратор БД виконує `CREATE EXTENSION vector`). Див. [База даних → pgvector](/backend/database#pgvector)                                               |
| `ECONNREFUSED` / помилка автентифікації під час `db:*`                                                                                    | Перевірте `PGSQL_HOST`, `PGSQL_PORT`, `PGSQL_USER`, `PGSQL_PASSWORD`.                                                                                                                                                                                                                                            |
| Помилки Redis (`NOAUTH`, `ECONNREFUSED`)                                                                                                  | `REDIS_PASSWORD` і `REDIS_PORT` мають збігатися з налаштуваннями сервера Redis.                                                                                                                                                                                                                                  |
| `bind: address already in use` для 5432/6379/3000/5173                                                                                    | Порт уже зайнятий. Звільніть його або змініть порт (`-p <host-port>:5432` у Docker плюс відповідна змінна в `.env`, `PORT` для backend).                                                                                                                                                                         |
| Сервер пише `start success`, але `curl /api/ping` дає `connection refused`, у лозі `Listening unix socket …`                              | У `.env` задано `APP_UNIX_PATH`: сервер слухає unix-сокет замість `HOST:PORT`. Видаліть рядок `APP_UNIX_PATH` з `.env` (порожнє значення означає `HOST:PORT`).                                                                                                                                                   |
| Після пароля адміна форма просить **Authenticator code**, а секрету немає                                                                 | Секрет друкує `make db-seed ARGS=--demo` (рядки `secret:` і `otpauth:`) лише під час створення адміна. Увійдіть як демо-користувач або задайте в `.env` нову адресу `SEED_ADMIN_EMAIL` і повторіть `make db-seed ARGS=--demo`: сід створить нового адміна й надрукує його секрет (наявний акаунт він не змінює). |
| Після входу в шапці **Disconnected**, у консолі `WebSocket error`, `1006`                                                                 | `DOMAIN` без порту. Встановіть `DOMAIN=127.0.0.1:3000` і перезапустіть backend.                                                                                                                                                                                                                                  |
| `pnpm install` скаржиться на engines                                                                                                      | Перемкніться на Node із `.nvmrc` (`nvm use`) і pnpm `>=9`.                                                                                                                                                                                                                                                       |
| Phone-auth не стартує через OTP-секрет                                                                                                    | Задайте `APP_KEY` або `AUTH_OTP_HMAC_KEY` довжиною від 32 символів.                                                                                                                                                                                                                                              |

::: tip Наступний крок
[Як влаштований бекенд](/guide/how-backend-works): що відбулося з кожним запитом, який ви щойно бачили в DevTools.
:::
