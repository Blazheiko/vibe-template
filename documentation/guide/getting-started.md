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

Тепер поруч є дві папки. `vibe-template` можна використати для наступного проєкту. **Усі подальші команди виконуйте в `acme`**. Там уже є власний файл `packages/backend/.env`.

**Запустіть застосунок.**

```bash
make first-run
make dev
```

`make first-run` встановлює залежності нового проєкту, запускає сервіси, створює базу даних і демонстраційні облікові записи. Коли `make dev` запустить сервери, відкрийте `http://localhost:5173`. Залиште термінал відкритим.

**Бачите сторінку входу?** Перейдіть до [кроку 5](#_5-перевірка-health) у другому терміналі або одразу [увійдіть у застосунок](#увіити). Кроки 2–4 пояснюють, як виконати підготовку й запуск вручну. Повторювати їх зараз не потрібно.

## 2. Файл `.env` для backend

Якщо виконуєте кроки вручну, після `cd ../acme` запустіть `make setup`. Команда встановить залежності й збере спільний пакет. Наявний файл `packages/backend/.env` залишиться без змін.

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

### Сервіси через Docker Compose

[docker-compose.yml](https://github.com/Blazheiko/vibe-template/blob/main/docker-compose.yml) у корені запускає все, з чим говорить backend локально. Сам backend і frontend при цьому працюють на хості через `pnpm dev`. Як запустити в контейнерах і застосунок, описано нижче: [Увесь застосунок у Docker Compose](#увесь-застосунок-у-docker-compose).

| Сервіс   | Образ                                       | Порт на `127.0.0.1`                          | Для чого                                                    |
| -------- | ------------------------------------------- | -------------------------------------------- | ----------------------------------------------------------- |
| postgres | `POSTGRES_IMAGE` (`postgres:16` для `base`) | `PGSQL_PORT` (5432)                          | База даних                                                  |
| redis    | `redis:7-alpine`                            | `REDIS_PORT` (6379)                          | сесії, WebSocket, throttling                                |
| s3       | `chrislusf/seaweedfs:4.50`                  | `S3_HOST_PORT` (8333)                        | S3-сумісне сховище: аватари, скриншоти бази знань           |
| mailpit  | `axllent/mailpit:v1.31.1`                   | `SMTP_PORT` (1025), `MAILPIT_UI_PORT` (8025) | перехоплює всі листи, веб-інтерфейс `http://localhost:8025` |

Під час ручного налаштування запустіть сервіси й залиште їх працювати.

```bash
make services-up
```

Після роботи їх можна зупинити командою `make services-down`. Дані залишаться в Docker.

Compose читає облікові дані й порти з `packages/backend/.env`, тобто з тих самих `PGSQL_*`, `REDIS_*` і `S3_*`, що й backend, тому обидві сторони завжди збігаються. Незадані значення беруть defaults з `.env.example`: `postgres`/`postgres`, Redis без пароля. Якщо задано `REDIS_PASSWORD`, Redis стартує з `requirepass`. `services:up` чекає, доки всі контейнери стануть `healthy`. Порти відкрито лише на `127.0.0.1`: це облікові дані для розробки, а не для спільної мережі.

Якщо порт уже зайнятий (наприклад, локальним PostgreSQL з Homebrew), `services-up` впаде з `bind: address already in use`. `make doctor` заздалегідь показує, який процес тримає порт. Локальний PostgreSQL з pgvector можна використовувати замість контейнера: `make services-up ARGS="redis s3 mailpit"` (`pnpm services:up redis s3 mailpit`). Деталі: [Команди make → Зайняті порти](/reference/make#заиняті-порти-і-свіи-postgresql).

PostgreSQL і Redis працюють без додаткових змінних. Щоб увімкнути завантаження файлів і пошту, додайте в `.env`:

```dotenv
# S3 (SeaweedFS): бакет створюється на старті, ключі — будь-які ваші
S3_ACCESS_KEY_ID=devaccesskey
S3_SECRET_ACCESS_KEY=devsecretkey
S3_BUCKET=acme
S3_ENDPOINT=http://127.0.0.1:8333
S3_REGION=us-east-1
CDN_URL=http://127.0.0.1:8333/acme

# пошта йде в Mailpit
SMTP_ENABLED=true
SMTP_HOST=127.0.0.1
SMTP_PORT=1025
SMTP_REQUIRE_TLS=false
SMTP_IGNORE_TLS=true
SMTP_FROM_EMAIL=noreply@example.com
```

Анонімне читання в сховищі відкрито лише під `S3_BUCKET/S3_PREFIX/` (за замовчуванням `app/`), бо браузер завантажує аватари й скриншоти напряму з `CDN_URL`. Решта бакета й перелік об'єктів потребують ключа. Як backend працює зі сховищем: [Сховище файлів](/backend/storage).

::: tip Порт уже зайнятий
Якщо на хості вже працюють PostgreSQL чи Redis, задайте в `.env` інші `PGSQL_PORT` / `REDIS_PORT` (наприклад `5433`): compose відкриє контейнер на цьому порту, і backend підключиться туди ж.
:::

::: warning Лише для розробки
Цей compose не призначений для production: облікові дані за замовчуванням відомі всім, а SeaweedFS працює в одно-процесному режимі `mini`. Розгортання описано на сторінці [Розгортання](/backend/deployment).
:::

### Увесь застосунок у Docker Compose

Щоб подивитися на застосунок без Node.js на хості або перевірити саме production-збірку, його можна запустити в compose разом із сервісами. Це той самий образ, що й для production ([`Dockerfile`](https://github.com/Blazheiko/vibe-template/blob/main/Dockerfile)): backend віддає зібраний frontend (`SERVE_STATIC=true`), тому все працює з одного origin `http://localhost:3000`. Hot reload тут немає: після змін у коді образ треба зібрати знову. Для щоденної розробки лишається `pnpm dev`.

```bash
make app-build   # scripts/docker-build.sh: образи acme:local і acme-landing:local
make app-up      # сервіси + migrate + app + landing, чекає, доки вони стануть healthy
make app-seed    # за бажанням: довідкові дані й demo-акаунти з SEED_* у .env
make app-logs    # лог застосунку
make app-down    # зупинити лише застосунок, сервіси працюють далі (назад до make dev)
make services-down   # зупинити все
```

Застосунок, міграції й лендінг описано в compose під профілем `app`, тому `make services-up` їх не запускає.

| Сервіс    | Що робить                                                                                                                                                                      |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `migrate` | одноразово виконує `pnpm db:create:prod && pnpm db:migrate` і завершується                                                                                                     |
| `app`     | `node dist/index.js` на `127.0.0.1:APP_PORT` (3000); стартує після успішного `migrate`. `up --wait` чекає його `HEALTHCHECK` (`/api/ready`)                                    |
| `landing` | [лендінг](/landing/) на nginx, `127.0.0.1:LANDING_PORT` (8080); кнопки ведуть на `http://localhost:APP_PORT`, тож порти змінюйте до `make app-build`. Healthcheck — `/healthz` |

[`scripts/docker-build.sh`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/docker-build.sh) збирає образ з тегом `APP_IMAGE` (за замовчуванням `acme:local`) і позначає його git-ревізією. Frontend збирається без Sentry і без `VITE_BASE_URL`, тобто з API на тому ж origin. Додаткові аргументи передаються в `docker build`, наприклад `make app-build ARGS=--no-cache`. Compose образ не збирає і не завантажує (`pull_policy: never`): без `make app-build` `app:up` завершиться помилкою `No such image: acme:local`.

**Змінні.** Контейнери отримують увесь `packages/backend/.env` (`APP_KEY`, ключі AI й OAuth, VAPID, ліміти), але compose перекриває ті значення, які всередині мережі compose мусять бути іншими:

| Що                    | Значення в контейнері                                                                                                       |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| адреса застосунку     | `APP_URL`, `FRONTEND_URL` = `http://localhost:APP_PORT`, `DOMAIN=localhost:APP_PORT`                                        |
| режим                 | `APP_ENV=local`, `APP_IS_PRODUCTION=false`, `SERVE_STATIC=true`, `DOC_PAGE=false`                                           |
| префікс API           | `API_PATH_PREFIX`: зі shell, інакше з `packages/backend/.env`, інакше `api`, як і під час `pnpm app:build`                  |
| PostgreSQL, Redis     | `PGSQL_HOST=postgres`, `PGSQL_PORT=5432`, `REDIS_HOST=redis`, `REDIS_PORT=6379`                                             |
| S3                    | `S3_ENDPOINT=http://s3:8333`, ключі й бакет — ті самі, що в сервісу `s3`; `CDN_URL=http://localhost:S3_HOST_PORT/S3_BUCKET` |
| пошта                 | Mailpit: `SMTP_ENABLED=true`, `SMTP_HOST=mailpit`, `SMTP_PORT=1025`, без TLS                                                |
| origin для CSRF і CSP | `CSRF_ALLOWED_ORIGINS`, `CSP_API_ORIGIN`, `CSP_WS_ORIGIN` порожні, тож беруться з `APP_URL` і `DOMAIN`                      |

`APP_ENV=local` потрібен з тієї ж причини, що й у `pnpm prod:local`: це plain http. З `production` cookie сесії мали б прапор `Secure`, WebSocket отримав би `wss://`, а CSP додала б `upgrade-insecure-requests`. Решта, зокрема `CSRF_ENFORCE` і `CSRF_STRICT_ORIGIN`, береться з вашого `.env` без змін.

::: tip Порт 3000 уже зайнятий
`make dev` теж слухає порт 3000. Щоб повернутися до розробки, виконайте `make app-down`: він прибирає контейнери `app` і `migrate`, а сервіси лишає. Щоб запускати обидва одночасно, зупиніть `make dev` або задайте в `.env` інший `APP_PORT`, наприклад `APP_PORT=3001`: тоді застосунок буде на `http://localhost:3001`, і всі адреси в таблиці вище підлаштуються під цей порт.
:::

Перевірено (2026-11-06, Docker Desktop на macOS):

- після `make app-up` усі контейнери `healthy`, `migrate` завершився з кодом 0;
- `/api/ready` повертає `ok`, `/` віддає SPA з CSP, у якій є origin застосунку й `CDN_URL`;
- вхід demo-користувача через CSRF; з `CSRF_ENFORCE=true` чужий origin отримує `403 origin_mismatch`;
- аватар завантажується в SeaweedFS і читається браузером з `CDN_URL`;
- лист скидання пароля з посиланням на `http://localhost:<APP_PORT>` з'являється в Mailpit;
- WebSocket за `ws://localhost:<APP_PORT>/api/websocket` відкривається;
- `make services-up` запускає лише чотири сервіси, `make services-down` зупиняє й застосунок.

### Що потрібно зараз, а що можна налаштувати пізніше

Для входу потрібні PostgreSQL і Redis. Профіль `base` працює зі звичайним PostgreSQL. Якщо встановлено модуль `support`, потрібне розширення pgvector. Генератор сам вибирає відповідний образ Docker. Рядки для додаткових модулів стосуються лише проєктів, де їх встановлено.

| Сервіс                                   | Для запуску     | Змінні                                             | Що відбувається без нього                                                                                                                                                                                                                                                                                                                                                                                                                    | Детальніше                                                  |
| ---------------------------------------- | --------------- | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| PostgreSQL                               | **обов'язково** | `PGSQL_*`                                          | Сервер не працює. З модулем `support` без pgvector `db:migrate` зупиняється на міграції модуля `support`, навіть якщо AI вам не потрібен                                                                                                                                                                                                                                                                                                     | [База даних](/backend/database#pgvector)                    |
| Redis                                    | **обов'язково** | `REDIS_*`                                          | Немає сесій: вхід неможливий                                                                                                                                                                                                                                                                                                                                                                                                                 | [Автентифікація](/backend/auth)                             |
| SMTP                                     | ні              | `SMTP_ENABLED`, `SMTP_*`                           | Листи не надсилаються й не ставляться в [чергу](/backend/queue). `forgot-password` відповідає `200` і нічого не ставить у чергу й не пише в лог. Реєстрація й повторне надсилання пишуть `warn` `Verification email not enqueued` з причиною (`Email service is disabled`, …), сповіщення — `info` `Mail not configured: notice not enqueued`; прив'язка адреси відповідає помилкою конфігурації. Demo-акаунти вже мають підтверджений email | [Пошта](/backend/mail)                                      |
| S3 (SeaweedFS локально)                  | ні              | `S3_*`, `CDN_URL`                                  | Завантаження аватара повертає `500 Failed to upload avatar`; скриншоти статей бази знань не зберігаються                                                                                                                                                                                                                                                                                                                                     | [Сховище файлів](/backend/storage)                          |
| AI-провайдер                             | ні              | `AI_TEXT_DRIVER`, `OPENAI_*`, `XAI_*`, `MISTRAL_*` | Чат підтримки показує `Failed to open support chat`, у лозі `OpenAI is not configured`. Embeddings для бази знань потребують саме `OPENAI_API_KEY`                                                                                                                                                                                                                                                                                           | [AI](/backend/ai)                                           |
| VAPID-ключі (Web Push)                   | ні              | `VAPID_*`                                          | `GET /api/push-subscriptions/vapid-public-key` → `500 VAPID keys not configured`, push-підписка неможлива                                                                                                                                                                                                                                                                                                                                    | [Web Push](/backend/web-push-notification#генерація-ключів) |
| SMS-провайдер                            | ні              | `AUTH_PHONE_ENABLED`, `AUTH_SMS_*`                 | Реєстрація, привʼязка й скидання пароля за SMS вимкнені: `400 Phone authentication is disabled`; вхід за номером і паролем працює лише з `AUTH_PHONE_ENABLED`                                                                                                                                                                                                                                                                                | [Автентифікація](/backend/auth#способи-входу)               |
| OAuth (Google, GitHub, GitLab, Facebook) | ні              | `GOOGLE_*`, `GITHUB_*`, `GITLAB_*`, `FACEBOOK_*`   | Кнопки входу через соцмережі не показуються: фронтенд бере список налаштованих провайдерів із `GET /api/auth/oauth/providers` ([SocialAuthButtons.vue](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/components/SocialAuthButtons.vue)). Провайдер з'являється, коли задано його `*_CLIENT_ID`, `*_CLIENT_SECRET` і `*_REDIRECT_URI`                                                                            | [Автентифікація](/backend/auth#способи-входу)               |
| Sentry                                   | ні              | `SENTRY_*`                                         | Помилки лише в логах                                                                                                                                                                                                                                                                                                                                                                                                                         | [Observability](/backend/observability)                     |

Підключайте інтеграції тоді, коли до них дійде ваш сценарій: змінні описано на сторінці [Конфігурація](/backend/configuration).

## 3. База даних

Якщо ви вже виконали `make first-run`, база й демоакаунти готові. Для ручного налаштування дочекайтеся завершення `make services-up` і виконайте в папці застосунку:

```bash
make db-create          # створює базу з назвою PGSQL_DB_NAME
make db-migrate         # створює таблиці та застосовує зміни схеми
make db-seed ARGS=--demo  # додає облікові записи для кроку 6
```

Для проєкту `acme` повідомлення `Database "acme" already exists.` означає, що база вже є. Продовжуйте з `make db-migrate`. Докладніше про [міграції та початкові дані](/backend/database).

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

## 5. Перевірка health

Маршрут `GET /ping` оголошено в [http-routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/http-routes.ts). HTTP-маршрути мають префікс `API_PATH_PREFIX`, за замовчуванням `api`:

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

Відкрийте `http://localhost:5173`, натисніть **Sign In** і введіть `SEED_ADMIN_EMAIL` та `SEED_ADMIN_PASSWORD` з вашого `.env`.

![Форма входу](/screenshots/login.jpg)

**Очікуваний результат:** відкривається Dashboard (`/dashboard`, в українському інтерфейсі «Огляд»): привітання, картки «Акаунт», «Безпека» (активні сесії, застосунок автентифікації й ключі доступу), «Сповіщення» з лічильником непрочитаних і, за наявності модуля `support`, «Підтримка», а для адміністратора ще картка адмінки з її сторінками. Статус з'єднання в шапці з'являється лише тоді, коли WebSocket-з'єднання перепідключається або втрачене.

![Dashboard після входу](/screenshots/dashboard.jpg)

Картка «Акаунт» або пункт меню «Мій акаунт» відкриває сторінку акаунта. На ній уже працюють зміна пароля, прив'язка телефону й email, режим і палітра та розмір шрифту. Аватар завантажується, якщо налаштовано S3 (див. таблицю вище).

### Подивитися запити в DevTools

Відкрийте DevTools → **Network** і оновіть сторінку.

| Що знайти                    | Що там побачити                                                                                                                                                                                                             |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/auth/login`       | Тіло запиту з email і паролем. У відповіді `{"status":"success","user":{...},"wsUrl":...,"wsToken":...,"csrfToken":...}` і [заголовок](/reference/glossary#header-заголовок) `Set-Cookie: uapi=...; HttpOnly; SameSite=Lax` |
| `GET /api/main/init`         | Запит при кожному завантаженні застосунку. Cookie `uapi` браузер надсилає сам. Відповідь — дані користувача, `wsUrl`, `wsToken`, новий `csrfToken`                                                                          |
| `websocket` (фільтр **WS**)  | З'єднання `ws://127.0.0.1:3000/api/websocket` зі статусом `101`. На вкладці **Messages** видно повідомлення, якими обмінюються клієнт і сервер                                                                              |
| будь-який `POST` після входу | Заголовок `x-csrf-token` — фронтенд додає його сам                                                                                                                                                                          |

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

Тіло входу описує схема [`login.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/schemas/auth/login.ts): `identifier` — email або телефон, `password` — пароль. Невідомі поля схема відхиляє: зі старим полем `email` замість `identifier` сервер відповість `422 validation_failed`.

## Усунення проблем

| Симптом                                                                                                                                   | Причина та рішення                                                                                                                                                                                                                                                                                     |
| ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| У лозі `SERVE_STATIC=true, but the static directory is missing`, сторінки на `:3000` не віддаються                                        | Увімкнено `SERVE_STATIC=true`, а каталогу `packages/backend/public` немає ([static-server.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/static-server.ts)). API працює. Встановіть `SERVE_STATIC=false` або зберіть фронтенд у `packages/backend/public`. |
| `db:migrate` зупиняється з `support module: the PostgreSQL server has no pgvector extension` або `… may not install the vector extension` | У PostgreSQL немає pgvector (візьміть образ `pgvector/pgvector`, `POSTGRES_IMAGE`) або роль не може встановити розширення (адміністратор БД виконує `CREATE EXTENSION vector`). Див. [База даних → pgvector](/backend/database#pgvector)                                                               |
| `ECONNREFUSED` / помилка автентифікації під час `db:*`                                                                                    | Перевірте `PGSQL_HOST`, `PGSQL_PORT`, `PGSQL_USER`, `PGSQL_PASSWORD`.                                                                                                                                                                                                                                  |
| Помилки Redis (`NOAUTH`, `ECONNREFUSED`)                                                                                                  | `REDIS_PASSWORD` і `REDIS_PORT` мають збігатися з налаштуваннями сервера Redis.                                                                                                                                                                                                                        |
| `bind: address already in use` для 5432/6379/3000/5173                                                                                    | Порт уже зайнятий. Звільніть його або змініть порт (`-p <host-port>:5432` у Docker плюс відповідна змінна в `.env`, `PORT` для backend).                                                                                                                                                               |
| Сервер пише `start success`, але `curl /api/ping` дає `connection refused`, у лозі `Listening unix socket:`                               | `APP_UNIX_PATH=` порожнє, а версія коду ще не містить виправлення. Видаліть рядок `APP_UNIX_PATH` з `.env`.                                                                                                                                                                                            |
| Після входу в шапці **Disconnected**, у консолі `WebSocket error`, `1006`                                                                 | `DOMAIN` без порту. Встановіть `DOMAIN=127.0.0.1:3000` і перезапустіть backend.                                                                                                                                                                                                                        |
| `pnpm install` скаржиться на engines                                                                                                      | Перемкніться на Node із `.nvmrc` (`nvm use`) і pnpm `>=9`.                                                                                                                                                                                                                                             |
| Phone-auth не стартує через OTP-секрет                                                                                                    | Задайте `APP_KEY` або `AUTH_OTP_HMAC_KEY` довжиною від 32 символів.                                                                                                                                                                                                                                    |

::: tip Наступний крок
[Як влаштований бекенд](/guide/how-backend-works): що відбулося з кожним запитом, який ви щойно бачили в DevTools.
:::
