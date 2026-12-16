---
sidebar:
    group: guide
    order: 17
---

# Сервіси й Docker Compose

[Швидкий старт](/guide/getting-started) запускає `make first-run`, який сам піднімає PostgreSQL і Redis. Ця сторінка пояснює, що це за сервіси, як запустити весь застосунок у контейнерах і які необов’язкові інтеграції можна налаштувати пізніше.

## Сервіси через Docker Compose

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

## Увесь застосунок у Docker Compose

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

## Що потрібно зараз, а що можна налаштувати пізніше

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
