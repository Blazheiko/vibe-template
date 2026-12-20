---
sidebar:
    group: backend
    order: 280
---

# Деплой

Ця сторінка описує, як зібрати застосунок для production, що міститься в [`Dockerfile`](https://github.com/Blazheiko/vibe-template/blob/main/Dockerfile) і які умови потрібні під час запуску. Змінні оточення детально описано на сторінці [Конфігурація](/backend/configuration), а безпеку — на сторінці [Безпека](/backend/security). Тут вони лише згадуються.

Покроковий деплой на сервер Hetzner через Dokploy (`docker-compose-prod.yml`, бази як сервіси Database, домени й TLS у Traefik) — [«Деплой на Hetzner через Dokploy»](/guide/deployment-dokploy).

## Збірка

Кореневий скрипт `pnpm build` виконує `pnpm -r build` ([`package.json`](https://github.com/Blazheiko/vibe-template/blob/main/package.json)). pnpm упорядковує пакети за залежностями workspace, тож `shared` збирається першим. `Dockerfile` задає порядок явно: `shared` → `frontend` → `backend`.

- **backend**: `tsc --build` ([`packages/backend/package.json`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/package.json)) компілює `src/` у `dist/` (`outDir`/`rootDir` у [`tsconfig.json`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/tsconfig.json)). Під час виконання аліаси `#app/*`, `#config/*`, `#vendor/*`, `#database/*`, `#drizzle/*` і `#logger` резолвляться через поле `imports` у `package.json` і вказують на `./dist/...`, тому `node dist/index.js` (`pnpm start`) працює без `tsx`.
- **frontend**: `build` запускає type-check, `vite build` і окрему збірку service worker (`vite.sw.config.ts`), див. [`packages/frontend/package.json`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/package.json). Результат потрапляє в `packages/frontend/dist`.
- Окремого скрипта copy-static немає. Фронтенд у `packages/backend/public` копіює сам `Dockerfile` (`cp -r packages/frontend/dist packages/backend/public`).

### Як віддається фронтенд

Бекенд віддає статику лише при `SERVE_STATIC=true` ([`config/app.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/app.ts), default `false`). Тоді [`static-server.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/static-server.ts) на старті кешує в пам'ять каталог `./public` відносно `process.cwd()`. `/` віддає `index.html`. Інший варіант — віддавати `frontend/dist` окремим хостингом або CDN (`CDN_URL`, див. [Маршрутизація і CDN](/backend/configuration#маршрутизація-і-cdn)).

::: warning
`Dockerfile` копіює фронтенд у `public` і задає `SERVE_STATIC=true` та `APP_ENV=production`, тож контейнер віддає фронтенд без додаткових змінних. Якщо фронтенд віддає проксі або CDN, перевизначте `-e SERVE_STATIC=false`. Коли `SERVE_STATIC=true`, а каталогу `public` немає, сервер пише попередження і стартує без статики ([`static-server.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/static-server.ts)). У `.env.optional.example` стоїть `SERVE_STATIC=false`, бо в dev фронтенд віддає Vite.
:::

### Лендінг

Публічна сторінка шаблону ([`packages/landing`](/landing/)) — окремий статичний сайт на своєму origin, наприклад `https://example.com` поряд із застосунком на `https://app.example.com`. Його образ збирається окремо ([`packages/landing/Dockerfile`](https://github.com/Blazheiko/vibe-template/blob/main/packages/landing/Dockerfile), nginx на `8080`), а адреси вшиваються під час збірки (`LANDING_APP_URL`, `LANDING_SITE_URL`, строгий режим за замовчуванням). Бекенд лендінг не віддає, і `LANDING_URL` бекенд не читає. Деталі й перевірка розгорнутого сайту: [Лендінг → Docker-образ](/landing/#docker-образ).

### CSP, коли фронтенд віддає проксі

При `SERVE_STATIC=true` бекенд сам ставить CSP на HTML (див. [Content-Security-Policy](/backend/security#content-security-policy)). Якщо HTML віддає nginx або CDN, політику документа треба задати там, з тим самим винятком для service worker:

```nginx
location = /service-worker.js {
    # CSP у відповіді зі скриптом worker'а діяла б на сам worker
    add_header Cache-Control "no-cache";
}

location / {
    try_files $uri /index.html;
    add_header Content-Security-Policy "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; style-src-elem 'self' 'unsafe-inline'; img-src 'self' data: blob: https://cdn.example.com; font-src 'self' data:; connect-src 'self' https://api.example.com wss://api.example.com; upgrade-insecure-requests" always;
}
```

Значення можна взяти з відповіді бекенда: `curl -sS -D - -o /dev/null https://<backend>/` при `SERVE_STATIC=true`.

### Локальний production-like запуск

`pnpm prod:local` ([`scripts/prod-local.sh`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/prod-local.sh)) збирає `shared`, frontend (з `VITE_BASE_URL=http://localhost:<PORT>`, без Sentry) і backend, копіює `frontend/dist` у `backend/public`, як `Dockerfile`, і стартує бекенд з `SERVE_STATIC=true`. Потрібні PostgreSQL і Redis з `packages/backend/.env`. Оскільки це plain http, скрипт задає `APP_ENV=local` і `APP_IS_PRODUCTION=false` (інакше `getWsUrl()` видав би `wss://`, а `upgrade-insecure-requests` зламав би всі запити). `PROD_LOCAL_SKIP_BUILD=true` пропускає збірку. Якщо ні оточення, ні `packages/backend/.env` не задають `QUEUE_PAYLOAD_KEYS` чи `QUEUE_DEDUPE_KEY`, скрипт підставляє одноразові ключі на цей запуск: шифровані задачі, що лишилися `pending`, наступний запуск з іншими ключами не прочитає.

Той самий образ, що йде в production, можна запустити локально в [docker-compose.yml](https://github.com/Blazheiko/vibe-template/blob/main/docker-compose.yml) разом з PostgreSQL, Redis, S3 і Mailpit: `pnpm app:build` збирає `vibe-template:local` ([`scripts/docker-build.sh`](https://github.com/Blazheiko/vibe-template/blob/main/scripts/docker-build.sh)), `pnpm app:up` запускає one-shot сервіс `migrate` (`db:create:prod`, `db:migrate`) і після нього `app`. Це і є схема з `depends_on: condition: service_completed_successfully` нижче. Подробиці й перелік змінних, які compose перекриває: [Швидкий старт](/guide/services#увесь-застосунок-у-docker-compose).

## Dockerfile

```mermaid
flowchart LR
  A[builder: ubuntu 24.04 + Node 24 + pnpm 9.15.0] -->|dist, public, migrations| B[production: ubuntu 24.04 + prod deps]
  M[one-shot: db:create:prod, db:migrate] -.->|перед rollout| C
  B --> C[USER app, CMD node dist/index.js, HEALTHCHECK /api/ready]
```

**Етап `builder`**

1. Образ `ubuntu:24.04`, закріплений за digest (`ubuntu:24.04@sha256:…`); digest оновлює Dependabot. Node.js 24 ставиться з apt-репозиторію NodeSource, який [`Dockerfile`](https://github.com/Blazheiko/vibe-template/blob/main/Dockerfile) додає сам: ключ підпису завантажується і звіряється з хешем `NODESOURCE_ASC_SHA256`, а пакети apt перевіряє за цим ключем. Скрипт `setup_24.x` через `curl | bash` не виконується. Коли NodeSource змінить ключ, збірка зупиниться на перевірці хеша: звірте новий ключ з їхнім оголошенням і оновіть значення. pnpm `9.15.0` вмикається через corepack.
2. Спочатку копіюються лише `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` і `package.json` трьох пакетів, далі виконується `pnpm install --frozen-lockfile`. Так шар із залежностями кешується.
3. `COPY . .` копіює проєкт без того, що виключає [`.dockerignore`](https://github.com/Blazheiko/vibe-template/blob/main/.dockerignore): `.git`, `node_modules`, `dist`, `coverage`, звіти тестів, кеш VitePress і всі `.env`/`.env.*`, крім `.env.example`. Тому локальні секрети не потрапляють ні в build context, ні в шари builder-етапу, а локальний `packages/frontend/.env` не вшивається у фронтенд-бандл — Vite бачить лише `VITE_SENTRY_*` з build-аргументів.
4. Build-аргументи `API_PATH_PREFIX`, `VITE_BASE_URL` і `VITE_SENTRY_*` (DSN, ENABLED, ENVIRONMENT, RELEASE, sample rates) стають `ENV`, бо Vite вшиває їх у бандл під час збірки. `VITE_API_PATH_PREFIX` Vite-конфіг виводить з `API_PATH_PREFIX` сам ([одне джерело](/backend/configuration#одне-джерело-адреси-и-префікса-api)).
5. Збираються `shared`, `frontend` і `backend`, після цього `frontend/dist` копіюється в `backend/public`.
6. У `shared/dist` і `backend/dist` лишається тільки те, що виконується: файли `.d.ts`, `.map` і `.tsbuildinfo` видаляються за іменем (Node знаходить `shared` через умову `import` у його `exports`, а source maps ніхто не читає: Node стартує без `--enable-source-maps`, у Sentry вони не завантажуються). Далі збірка падає, якщо там лишився файл не `.js`.

**Етап `production`**

1. Знову `ubuntu:24.04` за тим самим digest + Node 24 (так само, як у `builder`) + pnpm. `COREPACK_HOME=/opt/corepack` (доступний на читання всім), щоб користувач `app` запускав уже підготовлений pnpm без мережі. Створюється системний користувач `app` (uid < 1000) з домашнім каталогом `/home/app` — його потребує pnpm при one-shot запусках.
2. `pnpm install --frozen-lockfile --prod --filter backend...` ставить лише production-залежності бекенду та його workspace-залежностей. `drizzle-kit` міститься в `dependencies` бекенду, тому потрапляє в образ.
3. `ENV NODE_ENV=production`.
4. З `builder` копіюються `packages/backend/dist`, `packages/shared/dist`, `packages/backend/public`, `drizzle.config.ts` разом з `src/config/database.ts`, `src/drizzle/migrations` і `docs/support-knowledge-base` (його читає [`knowledge-base-init-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/knowledge-base-init-service.ts)).
5. `EXPOSE 3000`, `WORKDIR /app/packages/backend`, `USER app`. Файли застосунку належать root і лише читаються: у рантаймі застосунок нічого не пише на диск.
6. `HEALTHCHECK` (interval 30 с, timeout 5 с, start-period 20 с, retries 3): `curl -fsS http://127.0.0.1:${PORT:-3000}/api/ready | grep -q '"status":"ok"'` — readiness: контейнер `healthy`, лише коли відповідають PostgreSQL і Redis (див. [Observability](/backend/observability#health-check)). Перевіряється тіло, а не лише код: із `SERVE_STATIC=true` будь-який невідомий шлях повертає `index.html` зі статусом 200 (SPA fallback), тож перевірка лише статусу проходила б і при неправильному шляху.
7. `CMD ["node", "dist/index.js"]` — PID 1 є Node, тож `SIGTERM` від `docker stop` доходить до `stopGracefully`. Міграції на старті **не** запускаються.

Чого в образі немає:

- `.env` у production-етап не копіюється. Конфігурація передається через `-e`/`--env-file`. `dotenv/config` у [`index.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/index.ts) просто не знайде файл.
- Вихідних кодів `src/` (окрім міграцій), devDependencies і `tsx` теж немає.

### Команди

```sh
docker build -t vibe-template .
# з Sentry для фронтенду:
docker build -t vibe-template --build-arg VITE_SENTRY_DSN=<dsn> --build-arg VITE_SENTRY_ENABLED=true .

# один раз перед rollout нової версії (той самий образ, без -p):
docker run --rm --env-file ./production.env vibe-template pnpm db:create:prod
docker run --rm --env-file ./production.env vibe-template pnpm db:migrate

docker run -d -p 3000:3000 --env-file ./production.env vibe-template
```

::: warning Зміна запуску (feat-019)
До feat-019 контейнер сам виконував `db:create:prod` і `db:migrate` на кожному старті. Тепер це окремі one-shot запуски: якщо їх пропустити, нова версія стартує на старій схемі. У Kubernetes це init-контейнер або `Job` перед rollout, у Compose — окремий сервіс з `restart: "no"`, від якого залежить застосунок (`depends_on: condition: service_completed_successfully`).
:::

**Інший `API_PATH_PREFIX`: префікс треба задати і при збірці.** Префікс API вшивається в SPA під час збірки (з `API_PATH_PREFIX` builder-етапу), а сервер читає свій `API_PATH_PREFIX` під час запуску. Образ, зібраний без build-arg, містить SPA з префіксом `api`; якщо запустити його з `API_PATH_PREFIX=v1`, виклики SPA не дійдуть до API (`GET` отримає `index.html`, решта — `404`). Тому префікс передається двічі:

```sh
docker build -t vibe-template --build-arg API_PATH_PREFIX=v1 .
docker run -d -e API_PATH_PREFIX=v1 --env-file ./production.env vibe-template
```

Те саме стосується `VITE_BASE_URL` (API на іншому origin): [Dockerfile](https://github.com/Blazheiko/vibe-template/blob/main/Dockerfile) приймає його як build-arg. Чи пропонувати телефон, SPA дізнається від бекенда (`GET /auth/methods`, feat-351), а не зі збірки. Локальний `pnpm app:build` ([docker-build.sh](https://github.com/Blazheiko/vibe-template/blob/main/scripts/docker-build.sh)) бере префікс із `API_PATH_PREFIX` у `packages/backend/.env` (або зі змінної оточення), У compose `app` і `migrate` отримують `API_PATH_PREFIX` у тому самому порядку: зі shell, інакше з `packages/backend/.env` (його `pnpm app:up` передає як `--env-file`), інакше `api`. Тож `API_PATH_PREFIX=v1 pnpm app:build && API_PATH_PREFIX=v1 pnpm app:up` дає SPA і сервер з `/v1`, а healthcheck сервісу `app` питає `/v1/ready`. `make verify-compose` (частина `make check`) перевіряє це через `docker compose config`. Compose підставляє значення в healthcheck як є, без нормалізації, тож задавайте префікс без слешів (`v1`, не `/v1/`).

Збірка фронтенду кладе поруч з `index.html` файл `build-meta.json` з префіксом, для якого зібрано SPA (і `buildTimestamp`, мітку релізу, яку бере збірка service worker). На старті з `SERVE_STATIC=true` сервер порівнює його з `API_PATH_PREFIX` ([static-build-meta.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/static-build-meta.ts)) і при розбіжності пише в лог помилку з полями `builtFor` і `served`; сервер при цьому стартує. Якщо файла немає (статика з іншого джерела), перевірка нічого не каже.

**Healthcheck з іншим `PORT` або `API_PATH_PREFIX`.** Вбудована перевірка знає лише `PORT` і префікс `api`. Для іншого префікса перевизначте її при запуску, інакше контейнер стане `unhealthy`:

```sh
docker run -d -e API_PATH_PREFIX=v1 \
  --health-cmd "curl -fsS http://127.0.0.1:3000/v1/ready | grep -q '\"status\":\"ok\"' || exit 1" \
  --env-file ./production.env vibe-template
```

Healthcheck б'є в `/api/ready` (readiness): при недоступній БД чи Redis контейнер стає `unhealthy`. Docker сам контейнер не перезапускає; оркестратор, що зважає на health, виведе його з балансування. Liveness без залежностей — `/api/ping`.

`production.env` — ваш файл зі змінними за сторінкою [Конфігурація](/backend/configuration) (секрети в ньому лише ваші, у репозиторії їх немає). Хост і порт задаються через `HOST` (default `0.0.0.0`) і `PORT` (default `3000`).

### Перевірка (2026-10-24, feat-019)

macOS, Docker Desktop, `docker build --no-cache`:

|               | До       | Після    |
| ------------- | -------- | -------- |
| Build context | 83,45 MB | 124,7 kB |
| Час збірки    | 337 с    | 172 с    |
| Розмір образу | 813 MB   | 813 MB   |

- Секрети: canary-маркер у кореневому `.env` і `packages/shared/.env` не знайдено ні в builder-етапі (`grep -r` по всій ФС), ні в жодному шарі фінального образу (`docker save` + `grep`), ні в `docker history`; файлів `.env` в образах немає. Позитивний контроль тих самих команд знаходить `.env.example` у builder-етапі і `stopGracefully` у шарах.
- Одноразові `pnpm db:create:prod` і `pnpm db:migrate` від користувача `app` на чистому PostgreSQL з pgvector — успішно; на старті застосунку міграцій у лозі немає.
- `id -u` у контейнері — `999` (`app`); PID 1 — Node; `healthy` за замовчуванням; з `API_PATH_PREFIX=v1` контейнер працює, але стає `unhealthy`, а з перевизначеним `--health-cmd` — `healthy`.
- `docker stop -t 10` — у лозі `stop SIGTERM` і `server stop type: SIGTERM`, зупинка за 1 с, код виходу 0.

## Runtime

- **Змінні**: повний перелік наведено на сторінці [Конфігурація](/backend/configuration), про production-like режим (`APP_IS_PRODUCTION` або `APP_ENV`/`NODE_ENV` зі значенням `production`/`prod`) див. [Production-like режим](/backend/configuration#production-like-режим). Образ задає `NODE_ENV=production` і `APP_ENV=production`, тобто production-like режим. CSP ([`config/csp.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/csp.ts)) і схема WebSocket-адреси `wss://` ([`config/ws-url.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/ws-url.ts)) читають `isProductionLike`; `secure` у cookie ([`config/app.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/app.ts)) вмикається в production-like режимі або за будь-якого `APP_ENV`, крім `local`. Для staging-оточення задайте `APP_ENV=staging` разом з `APP_IS_PRODUCTION=true`: режим лишається production-like (`wss://`, суворий CSP, `Secure` cookie), а назва `staging` потрапляє в Sentry environment.
- **TLS і проксі**: сервер слухає HTTP (`server.listen(host, port)` у [`server.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/server.ts)), тож TLS завершується на реверс-проксі. За проксі потрібні `TRUST_PROXY=true` і `TRUSTED_PROXY_CIDRS`, див. [Trust proxy](/backend/security#trust-proxy-і-визначення-ip).
- **Unix socket**: якщо `APP_UNIX_PATH` задано й не порожнє, сервер викликає `listen_unix` замість TCP, і `HOST`/`PORT` тоді ігноруються. Порожнє `APP_UNIX_PATH=` (як у `.env.optional.example`) означає TCP на `HOST:PORT`. Шлях сокета обмежено ОС (`sun_path`): до 103 байтів на macOS, до 107 на Linux. Довший шлях зупиняє старт помилкою `Invalid app configuration: APP_UNIX_PATH is … bytes`: uWS на ньому падає в нативному коді без жодного рядка в лозі. Якщо `listen` / `listen_unix` не вдається (порт зайнятий, директорії немає, немає прав), старт завершується з `Failed to listen on …` і кодом 1, а не лишає процес, що нічого не обслуговує (feat-112). За nginx на unix-сокеті задайте `TRUST_UNIX_SOCKET_PROXY=true`: адреси піра на сокеті немає, тож без прапорця всі клієнти — `unknown` зі спільним бюджетом лімітів, а з ним IP береться з `X-Forwarded-For` / `X-Real-IP`, які ставить nginx.
- **Graceful shutdown**: [`index.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/index.ts) обробляє `SIGINT`, `SIGHUP`, `SIGTERM` і `uncaughtException`. Порядок — [`vendor/start/shutdown.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/shutdown.ts). `stopGracefully` спершу ставить на паузу worker [черги](/backend/queue#зупинка) (нових задач не бере), зупиняє [планувальник](#фонові-задачі), потім закриває listen socket (нові з'єднання не приймаються; новий запит на вже відкритому keep-alive з'єднанні отримує `503` і закриття), потім закриває всі WebSocket-з'єднання кодом `4201` і відкликає їхні токени паралельно: збій Redis лише логується й не зупиняє решту зупинки (feat-112). Upgrade, що ще чекав перевірки токена, після цього отримує `503`, а не відкриває сокет; зупинка до 3 с чекає записів `user_online` про відключення, які щойно запустили закриті сокети, щоб `pool.end()` їх не обірвав (feat-138). Перед цим вона до `SHUTDOWN_HTTP_DRAIN_MS` (5 с) чекає HTTP-запити, що вже виконуються, а потім до 5 с — задачі [черги](/backend/queue#зупинка), що виконуються (незавершені поверне reap). Неперехоплений виняток не чекає ні запитів, ні задач і виходить з кодом 1. Далі — `flush` Sentry (2 с), закриває пул PostgreSQL і Redis, а потім викликає `process.exit(0)`. У контейнері PID 1 — Node (`CMD` у exec-формі), тож `docker stop` закінчується через `stopGracefully` з кодом 0.
- **Sentry**: бекенд читає `SENTRY_DSN`, `SENTRY_ENVIRONMENT`, `SENTRY_RELEASE` тощо під час виконання ([`config/sentry.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/sentry.ts)). Фронтенду потрібні `VITE_SENTRY_*` як `--build-arg` під час збірки.

### Rate limit на edge

Локальні ліміти бекенду (L1, маршрути, upgrade рівня 1, WS-повідомлення) живуть у пам'яті кожного процесу і захищають сам процес; з N інстансами їхній бюджет N×. Чутливі дії (вхід, реєстрація, SMS, скидання пароля) і upgrade рівня 2 обмежує спільний бюджет у Redis, див. [Обмеження частоти запитів](/backend/security#обмеження-частоти-запитів). Ліміт на реверс-проксі — опційний додатковий шар на вході, а не заміна відсутньої функції. Приклад для nginx із шляхами за замовчуванням (`API_PATH_PREFIX=api`):

```nginx
limit_req_zone  $binary_remote_addr zone=api:10m rate=10r/s;
limit_req_zone  $binary_remote_addr zone=ws_upgrade:10m rate=1r/s;
limit_conn_zone $binary_remote_addr zone=ws_conn:10m;

# За замовчуванням nginx відповідає 503; клієнту потрібен 429.
limit_req_status  429;
limit_conn_status 429;

location /api/websocket {
    limit_req  zone=ws_upgrade burst=20 nodelay;
    limit_conn ws_conn 20;
    proxy_pass http://backend;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    # Any proxy_set_header here cancels inherited ones: repeat the forwarding headers.
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Real-IP       $remote_addr;
}

location /api/ {
    limit_req zone=api burst=50 nodelay;
    proxy_pass http://backend;
    # uWebSockets.js answers 505 to HTTP/1.0, nginx's default for upstreams.
    proxy_http_version 1.1;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Real-IP       $remote_addr;
}
```

Зона `limit_req_zone` спільна лише в межах одного nginx. Якщо незалежних edge-вузлів кілька, кожен рахує свою квоту. Деталі в [документації nginx](https://nginx.org/en/docs/http/ngx_http_limit_req_module.html). Щоб бекенд бачив справжній IP клієнта, потрібні `TRUST_PROXY=true` і `TRUSTED_PROXY_CIDRS`.

::: danger Перезаписуйте forwarding-заголовки
Без `proxy_set_header` nginx пересилає `X-Forwarded-For` клієнта як є. Бекенд довіряє nginx і бере з ланцюжка найправіший недовірений IP, тобто значення, яке клієнт вписав сам. Ротацією підробленого `X-Forwarded-For` можна обійти всі per-IP ліміти бекенду, зокрема ліміт логіну. Edge-ліміт nginx при цьому лишається чинним.

- Якщо nginx — перший вузол, що приймає клієнта, найпростіше задати `X-Forwarded-For $remote_addr` і `X-Real-IP $remote_addr`, як у прикладі. `$proxy_add_x_forwarded_for` теж безпечний: він дописує справжній IP праворуч, а `getIP()` обходить ланцюжок справа наліво і пропускає лише довірені проксі, тож підроблений префікс клієнта ігнорується. Але для цього кожен довірений проксі має коректно дописувати ланцюжок, а `TRUSTED_PROXY_CIDRS` має точно відповідати адресам цих проксі.
- `proxy_set_header` успадковується з батьківського рівня лише тоді, коли в `location` немає жодного власного `proxy_set_header` ([документація nginx](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_set_header)). Тому в WS-блоці, де задано `Upgrade` і `Connection`, forwarding-заголовки треба повторити.
- Якщо перед nginx стоїть ще один довірений балансувальник, використовуйте `$proxy_add_x_forwarded_for` і додайте адресу балансувальника в `TRUSTED_PROXY_CIDRS`. Або `set_real_ip_from` + `real_ip_header` у nginx.
  :::

Перевірка: з низьким лімітом бекенду надішліть кілька запитів, кожен з іншим підробленим `X-Forwarded-For`. Квота має вичерпатися так само, як без заголовка:

```sh
for i in 1 2 3 4 5 6; do
  curl -s -o /dev/null -w '%{http_code}\n' -H "X-Forwarded-For: 203.0.113.$i" https://<host>/api/main/init
done
```

## База даних у production

- `pnpm db:create:prod` (`node dist/scripts/create-database.js`) лише створює БД. Розширення `vector` встановлює `db:migrate` (міграція модуля `support`), тож PostgreSQL має містити pgvector, а роль з `PGSQL_USER` — право його встановити, або адміністратор БД виконує `CREATE EXTENSION vector` заздалегідь; інакше міграція зупиняється з підказкою. Образ Database-сервісу (Dokploy) — `POSTGRES_IMAGE` з `packages/backend/.env.example`. Що це за вимога і як її виконати на керованому PostgreSQL, див. [База даних → pgvector](/backend/database#pgvector).
- `pnpm db:migrate` (`drizzle-kit migrate`) працює в образі, бо там є `drizzle-kit`, `drizzle.config.ts`, `src/config/database.ts` і `src/drizzle/migrations`. Застосунок, `db:create:prod` і `db:migrate` беруть `PGSQL_*` з однаковими defaults; у продакшні все одно задавайте їх явно.
- Міграції — окремий one-shot запуск образу перед rollout (див. [Команди](#команди)); репліки застосунку їх не запускають, тож гонки між репліками немає.

::: warning Міграції не зворотно сумісні
Шаблон не має власних розгортань і не тримає шарів сумісності: міграція може видалити те, що ще читає попередня версія сервера, а API — відхилити те, що ще надсилає вкладка попереднього фронтенду. Запускати міграції до зупинки старих інстансів безпечно лише тоді, коли реліз це прямо каже. Реліз, де це не так:

- **feat-236** (колишня `20261120170831_notification_center`, тепер у `…_init`; до feat-407: відтоді міграція модуля `push` створює `push_subscriptions` без колонки) видаляє `push_subscriptions.notification_types`. Старий інстанс ще вибирає цю колонку, тож його маршрути push-підписок і відправка push падають, доки його не замінять. Вкладка старого фронтенду ще надсилає `notificationTypes` під час підписки на push і отримує від нового сервера `422`, доки її не перезавантажать (банер оновлення service worker це пропонує).

Якщо шаблон уже працює з трафіком, зупиніть старі інстанси (або виведіть їх з балансувальника) перед міграцією такого релізу, або розбийте його на два власні релізи: спершу код, що вже не читає колонку, потім міграцію.
:::

## Фонові задачі

[Планувальник](/backend/scheduler) працює всередині процесу `app`, окремого контейнера для нього немає.

- **Репліки.** Задачі можуть працювати на всіх репліках: lease у Redis (`sched:lease:<job>`) не дає задачі виконуватися двічі одночасно. Щоб задачі виконувала лише одна репліка, задайте `SCHEDULER_ENABLED=false` на решті. Окрему задачу вимикає `SCHEDULER_DISABLED_JOBS`.
- **Redis з `maxmemory-policy noeviction`.** За політики `volatile-*` чи `allkeys-*` Redis може витіснити lease-ключ, і дві копії задачі перекриються. У `redis:7` з [docker-compose.yml](https://github.com/Blazheiko/vibe-template/blob/main/docker-compose.yml) це значення за замовчуванням; у керованому Redis перевірте його (`CONFIG GET maxmemory-policy`).
- **Зупинка.** `stopHandler` спершу зупиняє планувальник (поточну задачу перериває і чекає до 5 с, `outcome: shutdown`), потім сервер. Разом з очікуванням HTTP-запитів (до 5 с, `SHUTDOWN_HTTP_DRAIN_MS`), задач черги (до 5 с), `user_online` (до 3 с) і `flush` Sentry (2 с) зупинка може тривати понад 10 с, а це типовий час, який Docker чекає перед `SIGKILL`. Тому сервіс `app` у [docker-compose-prod.yml](https://github.com/Blazheiko/vibe-template/blob/main/docker-compose-prod.yml) і [docker-compose.yml](https://github.com/Blazheiko/vibe-template/blob/main/docker-compose.yml) має `stop_grace_period: 25s`; на іншій платформі задайте щонайменше стільки ж.
- **Ручний запуск у контейнері.** `docker compose exec app node dist/scripts/run-job.js <name> [--dry-run]`. Скрипт бере той самий lease, що й розклад; код виходу `75` означає, що задача саме виконується деінде. Див. [Ручний запуск](/backend/scheduler#ручнии-запуск).

## Redis і S3

- Redis обов'язковий: у ньому зберігаються сесії, і під час shutdown застосунок закриває з'єднання з ним. Див. [Redis](/backend/database#redis) і [Конфігурація → Redis](/backend/configuration#redis).
- [`corsS3.xml`](https://github.com/Blazheiko/vibe-template/blob/main/corsS3.xml) у корені — CORS-конфігурація бакета S3/MinIO: лише `GET`/`HEAD` з origin застосунку (placeholder `https://app.example.com`). Файли вантажить і видаляє бекенд, тож браузеру запис у бакет не потрібен. Застосовується вручну до бакета, код її не читає. Для кількох оточень див. [`corsS3.prod.example.xml`](https://github.com/Blazheiko/vibe-template/blob/main/corsS3.prod.example.xml).

## CI/CD

У `.github/workflows` дев'ять workflow. На PR у `dev` CI не запускається (зміни зливаються за локальними перевірками); перевірки йдуть на PR у `main`, на push у `main`, за розкладом і вручну:

- [`ci.yml`](https://github.com/Blazheiko/vibe-template/blob/main/.github/workflows/ci.yml) — на PR у `main`, push у `main` і вручну: job `quality` (`make check-static` і юніт-тести, backend, frontend і shared з coverage), `e2e` (Playwright у Chromium) і `e2e-live` (SPA проти справжнього бекенду, PostgreSQL і Redis, набір `live`).
- [`e2e-extra.yml`](https://github.com/Blazheiko/vibe-template/blob/main/.github/workflows/e2e-extra.yml) — Playwright-набори, задовгі для обов'язкових jobs: на production-збірці, яку віддає бекенд, `test:e2e:security` (CSRF і service worker), `test:e2e:csp` (CSP у режимах enforce і report-only), `test:e2e:stale-build` (деплой під відкритою вкладкою) і `test:e2e:live live-passkey` / `live-prefix`; а також `test:e2e:browsers` (Firefox, WebKit, Mobile Safari) і `test:e2e:sentry` (модуль sentry); на PR у `main` зі змінами фронтенду, `shared`, бекенду чи `scripts/`, щоночі і вручну. Не required check.
- [`pg-tests.yml`](https://github.com/Blazheiko/vibe-template/blob/main/.github/workflows/pg-tests.yml) — інтеграційні тести `*.pg.test.ts` проти PostgreSQL з образом `POSTGRES_IMAGE` і проти звичайного `postgres:16` для перевірки pgvector модуля `support` (`pnpm --filter backend test:pg`) на PR у `main` і push у `main`, коли змінюється бекенд або `shared`.
- [`redis-tests.yml`](https://github.com/Blazheiko/vibe-template/blob/main/.github/workflows/redis-tests.yml) — інтеграційні тести `*.redis.test.ts` проти Redis (`pnpm --filter backend test:redis`), за тими самими шляхами.
- [`docker-images.yml`](https://github.com/Blazheiko/vibe-template/blob/main/.github/workflows/docker-images.yml) — збирає обидва production-образи без публікації: застосунок (`Dockerfile`, з аргументами `scripts/docker-build.sh`: префікс `api`, без Sentry) і лендинг (`packages/landing/Dockerfile` у строгому режимі); перевіряє, що в образі застосунку є `dist/index.js` і `public/index.html`, а `index.html` лендингу веде на адресу застосунку. Ловить зламану збірку образу, якої не бачать інші перевірки (наприклад, файл, який збірка читає, а `Dockerfile` не копіює). На PR у `main` і push у `main` зі змінами `packages/`, Dockerfile, `.dockerignore`, `scripts/eslint-rules/`, бази знань підтримки чи маніфестів, і вручну.
- [`docs.yml`](https://github.com/Blazheiko/vibe-template/blob/main/.github/workflows/docs.yml) — збирає цей сайт документації на PR у `main` і деплоїть його після push у `main`.
- [`postgres-image.yml`](https://github.com/Blazheiko/vibe-template/blob/main/.github/workflows/postgres-image.yml) — допоміжний (`workflow_call`): читає `POSTGRES_IMAGE` з `packages/backend/.env.example` для сервісу PostgreSQL у `ci.yml`, `pg-tests.yml` і `e2e-extra.yml`, тож CI бере той самий образ, що й `docker-compose.yml` локально. Сам не запускається.
- [`profiles.yml`](https://github.com/Blazheiko/vibe-template/blob/main/.github/workflows/profiles.yml) — щоночі й вручну, лише в шаблоні (`new-project` не переносить його в проєкт): проєкти з `make new-project PROFILE=base` і `PROFILE=full` наскрізно (`make check`, PostgreSQL з `POSTGRES_IMAGE` проєкту, міграції, демо-сід, старт і вхід демо-адміна з MFA, маршрути кожного модуля: 200 у проєкті з ним, 404 без нього (модуль без маршрутів — те, що він кладе у збірку проєкту: є чи немає), промпти `ai` прочитані на старті, `test-pg` / `test-redis`, лендинг, назви) і `template:add` у проєкті `base` (`requires`, матриця pgvector для зовнішньої БД, схема як у проєкті `full`). Кроки — [`.github/scripts/profiles.sh`](https://github.com/Blazheiko/vibe-template/blob/main/.github/scripts/profiles.sh); переліку модулів у workflow немає (маршрути, які перевіряються для кожного модуля, — у [`.github/scripts/profile-sign-in.mjs`](https://github.com/Blazheiko/vibe-template/blob/main/.github/scripts/profile-sign-in.mjs)).
- [`audit.yml`](https://github.com/Blazheiko/vibe-template/blob/main/.github/workflows/audit.yml) — раз на тиждень і вручну: `pnpm audit --prod` друкує повний звіт і падає на advisory рівня high або critical. Читає лише `pnpm-lock.yaml`, залежності не встановлює.

**Залежності.** [`dependabot.yml`](https://github.com/Blazheiko/vibe-template/blob/main/.github/dependabot.yml) оновлює GitHub Actions (закріплені за SHA), digest базового образу в `Dockerfile` (`docker`) і відкриває PR лише для вразливих npm-пакетів (`npm` з `open-pull-requests-limit: 0`; потрібне ввімкнене «Dependabot security updates» у налаштуваннях репозиторію). `pnpm.onlyBuiltDependencies` у кореневому [`package.json`](https://github.com/Blazheiko/vibe-template/blob/main/package.json) дозволяє lifecycle-скрипти лише `esbuild`: `postinstall` будь-якої іншої залежності pnpm не виконує. Якщо нова залежність потребує збірки під час встановлення, додайте її до цього списку свідомо.

::: warning
Workflow для публікації Docker-образу або деплою застосунку немає: `docker-images.yml` лише перевіряє, що образи збираються. Образ збирається і публікується вручну.
:::

## Чекліст

- [ ] PostgreSQL з pgvector доступний, усі `PGSQL_*` задані явно.
- [ ] Redis доступний.
- [ ] `pnpm db:create:prod` і `pnpm db:migrate` виконано one-shot запуском образу перед rollout.
- [ ] Healthcheck відповідає вашим `PORT` / `API_PATH_PREFIX`.
- [ ] `CSRF_ALLOWED_ORIGINS` з origin фронтенду: образ задає `APP_ENV=production`, і без цієї змінної сервер не стартує ([CSRF](/backend/security#csrf)).
- [ ] `APP_ENV=production`, `APP_KEY` і решта пунктів із [чекліста безпеки](/backend/security#чекліст-для-production).
- [ ] MFA: `MFA_ENCRYPTION_KEYS` (згенеровано в checkout репозиторію `pnpm --filter backend mfa:keys` або в контейнері образу `node dist/scripts/mfa-keys.js`, у секретах середовища; [ключі шифрування](/backend/mfa#ключі-шифрування)), `WEBAUTHN_RP_ID` і `WEBAUTHN_ORIGINS` задано (RP ID не змінюють після запуску); персонал має другий фактор; рекомендовано `MFA_STAFF_FACTOR=passkey` у [порядку перемикання](/backend/mfa#персонал).
- [ ] Черга: `QUEUE_PAYLOAD_KEYS` і `QUEUE_DEDUPE_KEY` задано (без них `docker-compose-prod.yml` не стартує, а сервер падає на старті); згенеровано `pnpm --filter backend queue:keys` у checkout, `node dist/scripts/queue-keys.js` у контейнері образу або рядками `openssl` з `.env.prod.example`, у секретах середовища. Втрата `QUEUE_PAYLOAD_KEYS` робить нечитабельними шифровані задачі, що ще чекають ([ключі черги](/backend/queue#ключі)); міграцію `…_queue_jobs` (таблиця `jobs`) застосовано.
- [ ] TLS на проксі, `TRUST_PROXY` і `TRUSTED_PROXY_CIDRS` налаштовано (на unix-сокеті — `TRUST_UNIX_SOCKET_PROXY=true`).
- [ ] Визначено, хто віддає фронтенд: `SERVE_STATIC=true` або окремий хостинг/CDN.
- [ ] `VITE_SENTRY_*` передано як build-args, `SENTRY_*` — як runtime env.
- [ ] Якщо `API_PATH_PREFIX` не `api`: образ зібрано з `--build-arg API_PATH_PREFIX=<той самий префікс>`, у лозі старту немає помилки про інший префікс SPA.
- [ ] CORS бакета ([`corsS3.xml`](https://github.com/Blazheiko/vibe-template/blob/main/corsS3.xml)) обмежено вашим доменом.
