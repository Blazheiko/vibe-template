---
sidebar:
    group: integrations
    order: 10
---

# Сховище файлів (S3)

Бекенд зберігає файли користувачів в S3-сумісному сховищі (AWS S3, MinIO, DigitalOcean Spaces тощо). Уся робота з ним іде через один модуль-обгортку над `@aws-sdk/client-s3`: [`s3.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/storage/s3.ts). Зараз сховище використовують дві фічі: аватари користувачів і скриншоти статей бази знань (support).

Змінні оточення `S3_*` описано в розділі [Сховище S3](/backend/configuration#сховище-s3). Тут їх не повторюємо.

## Налаштування клієнта

Конфіг читається з [`config/disk.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/disk.ts): `s3Region`, `s3AccessKeyId`, `s3SecretAccessKey`, `s3Endpoint`, `s3Bucket`, `s3Prefix`, `s3StaticDataPrefix`, `s3DynamicDataPrefix`.

[`s3.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/storage/s3.ts) створює один `S3Client` під час імпорту модуля:

- **Endpoint.** Якщо `S3_ENDPOINT` порожній, SDK працює зі стандартним AWS. Якщо endpoint задано без схеми, до нього додається `https://`. Так поводився старий клієнт `minio`.
- **Region.** `S3_REGION` або `us-east-1`. Порожній рядок теж замінюється на значення за замовчуванням (`||`, а не `??`), бо SDK не приймає порожній регіон.
- **`forcePathStyle`** вмикається для будь-якого кастомного endpoint, у якому немає `amazonaws.com`. Тому MinIO та Spaces адресуються path-style (`https://host/bucket/key`).
- **`requestChecksumCalculation` / `responseChecksumValidation` = `WHEN_REQUIRED`.** Нові версії SDK за замовчуванням додають CRC-контрольні суми, а частина S3-сумісних сховищ такі запити відхиляє.
- Під час старту в лог пишуться `endpoint`, `bucket` і `region`. Ключі доступу в лог не потрапляють.

Тест [`s3.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/storage/s3.spec.ts) перевіряє три сценарії: `buildObjectKey` додає налаштовані префікси, `deleteFromS3` видаляє ключ із тими самими префіксами, що й завантаження та presign, а endpoint без схеми дає HTTPS і path-style адресацію.

## Ключі об'єктів

`buildObjectKey(key)` (експортується з `s3.ts`) формує повний ключ так: `${S3_PREFIX ?? 'app'}/${S3_DYNAMIC_DATA_PREFIX ?? 'uploads'}/${key}`. Слеші на краях префіксів обрізаються. У базі зберігається лише **відносний** ключ:

| Дані               | Відносний ключ                            | Де формується                                                                                                                                         |
| ------------------ | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Аватар             | `avatars/<userId>/<uuid>.<ext>`           | [avatar-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/avatar/avatar-service.ts)                  |
| Скриншот статті KB | `knowledge-base/<articleId>/<uuid>.<ext>` | [knowledge-base-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/knowledge-base-service.ts) |

Розширення (`jpg`, `png`, `webp`) і `ContentType` об'єкта беруться з типу, визначеного за вмістом файлу (див. нижче); ім'я файлу клієнта на ключ не впливає.

## Операції модуля

| Функція                                        | Що робить                                                                                                                                               |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `uploadToS3(key, body, contentType, options?)` | `PutObjectCommand` з `buildObjectKey(key)`, `ContentType` і `ContentLength`. Опційно передає `ACL: 'public-read'` (`publicRead`) і `ContentDisposition` |
| `deleteFromS3(key)`                            | `DeleteObjectCommand` з `buildObjectKey(key)` — як і решта функцій, приймає відносний ключ                                                              |
| `presignUrl(key, expirySeconds = 3600)`        | Presigned **GET** URL через `@aws-sdk/s3-request-presigner` (`getSignedUrl`)                                                                            |
| `downloadFromS3(key)`                          | `GetObjectCommand`, повертає `{ data: Buffer, contentType }`                                                                                            |

Presigned PUT і multipart-upload з браузера напряму в бакет у коді **не реалізовано**.

## Як відбувається завантаження

Обидва сценарії працюють однаково: браузер надсилає `multipart/form-data` **на бекенд**, бекенд перевіряє файл і сам кладе його в S3.

- **Аватар:** `POST /avatar/upload`, поле `avatar`, middleware `session_web`, `csrf_guard`, `auth_guard`. Видалення: `DELETE /avatar/` ([features/avatar/routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/avatar/routes.ts), [avatar-controller.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/avatar/avatar-controller.ts)).
- **Скриншот KB:** `POST /admin/knowledge-base/:id/screenshot`, поле `screenshot`, додатково `can:kb.write` ([admin-knowledge-base-controller.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/admin-knowledge-base-controller.ts)).

Обидва маршрути мають `allowedContentTypes: ['multipart']` і `EmptyFormInputSchema`. Глобальний ліміт тіла для multipart задає `APP_MAX_MULTIPART_BODY_SIZE` (за замовчуванням 50 MB, [app.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/app.ts)), але кожен із двох маршрутів **звужує його власним `maxBodySize`**: розмір дозволеного файлу плюс запас на multipart-обгортку (`MULTIPART_OVERHEAD_BYTES`, 64 KiB: рядки boundary, заголовки частини, кілька малих текстових полів). Для аватара це 10 MiB + 64 KiB, для скриншота KB — 5 MiB + 64 KiB ([upload-limits.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/http/upload-limits.ts)). Файл рівно в дозволений розмір проходить, а тіло понад ліміт відхиляється з `413` ще до читання (за `Content-Length`) або посеред потоку (chunked), тож 50 MB не збираються в пам'яті заради файлу, який сервіс усе одно відхилив би. Група `avatar` додатково має rate limit 10 запитів на хвилину з IP. Перевірка файлу в сервісі лишається (вона дає зрозумілу помилку `400`). Детальніше про читання тіла — [Життєвий цикл запиту](/backend/request-lifecycle).

Перевірки в сервісах:

| Фіча     | Макс. розмір | Дозволені MIME                          |
| -------- | ------------ | --------------------------------------- |
| Аватар   | 10 MB        | `image/jpeg`, `image/png`, `image/webp` |
| Скриншот | 5 MB         | `image/png`, `image/jpeg`, `image/webp` |

Тип перевіряється **за вмістом**: [`detectImageType`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/storage/detect-image-type.ts) читає сигнатуру файлу (PNG `89 50 4E 47 0D 0A 1A 0A`, JPEG `FF D8 FF`, WebP `RIFF…WEBP`). Файл приймається, лише коли виявлений тип дозволений **і** збігається з заявленим у multipart `Content-Type`; інакше `400 bad_request` («Invalid file type»). GIF, SVG та інші формати не розпізнаються й відхиляються.

Заміна аватара і скриншота KB іде в одному порядку ([avatar-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/avatar/avatar-service.ts), [knowledge-base-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/knowledge-base-service.ts)):

1. Новий об'єкт завантажується під новим випадковим ключем. Якщо S3 відмовив, рядок і старий об'єкт лишаються як були.
2. Рядок блокується (`SELECT … FOR UPDATE` у транзакції), у нього записується новий ключ, і репозиторій повертає **ключ, який був у рядку в цю мить** (`replaceAvatarIfSessionToken`, `replaceScreenshot`). Для аватара це відбувається лише поки сесія ще поточна.
3. Видаляється саме цей попередній ключ (best-effort: помилка лише пишеться в лог як `warn`).

Якщо крок 2 нічого не змінив (сесію відкликано, статтю видалено), щойно завантажений об'єкт видаляється. Якщо крок 2 **кинув помилку**, транзакція могла закомітитися, а відповідь загубитися (обрив з'єднання на `COMMIT`). Тому новий об'єкт видаляється лише тоді, коли PostgreSQL сам відповів помилкою (у неї є SQLSTATE і `severity`; код Node на кшталт `EPIPE` чи `EPERM` такою відповіддю не є), тобто транзакцію відкочено. Якщо відповіді не було (timeout, обрив з'єднання), об'єкт лишається з `warn`, бо зайвий файл у сховищі менша шкода, ніж зламане зображення. Повторне читання рядка цього не розрізняло: з іншого з'єднання `COMMIT`, що ще в дорозі (синхронна реплікація, завислий сокет), не видно. Попередній ключ береться з рядка під замком, а не з читання до завантаження. Тому з двох паралельних замін кожна видаляє те, що записала інша, і в сховищі лишається рівно той об'єкт, на який вказує рядок. Видалення аватара чи скриншота, а також видалення статті (`DELETE … RETURNING screenshot_key`), так само видаляють ключ, отриманий з того самого запиту: завантаження, що проскочило між читанням і видаленням, не лишає осиротілого об'єкта. Зміна скриншота не змінює `content_version` статті, тож не скасовує її індексацію ([AI → Версія тексту](/backend/ai)).

```mermaid
sequenceDiagram
    participant B as Браузер
    participant API as Бекенд (uWS)
    participant S as Сервіс
    participant S3 as S3 / MinIO
    participant DB as БД
    B->>API: POST multipart/form-data (avatar | screenshot)
    API->>API: ліміт тіла, CSRF, auth
    API->>S: файл (UploadedFile)
    S->>S: перевірка розміру та MIME
    S->>DB: знайти користувача / статтю
    S->>S3: PutObject(новий ключ)
    S->>DB: FOR UPDATE, новий ключ, повернути попередній
    alt рядок оновлено
        S->>S3: DeleteObject(попередній ключ), best-effort
        S-->>B: 200 { status: ok, ... }
    else збій або сесію відкликано / статтю видалено
        S->>S3: DeleteObject(новий ключ)
        S-->>B: помилка
    end
```

## Як файли віддаються

- **Аватари** завантажуються з `ACL: public-read` ([avatar-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/avatar/avatar-service.ts)) і читаються напряму з CDN. Бекенд віддає фронтенду `cdnUrl` (`CDN_URL`), `s3Prefix` і `s3DynamicDataPrefix` ([main-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/main/main-service.ts)). Фронтенд будує URL у `getStorageFileUrl` ([storage-url.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/storage-url.ts), [avatar-url.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/avatar-url.ts)). Якщо `CDN_URL` порожній, аватар не показується.
- **Скриншоти KB** публічні: це довідковий контент, не секрет. Адмін завантажує їх з `ACL: public-read` ([knowledge-base-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/knowledge-base-service.ts)). `GET /support/screenshot/:articleId` (потрібен `auth_guard`) для **активної** статті відповідає `302` з `Location: <CDN_URL>/<повний ключ>` ([support-controller.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/support-controller.ts)). Якщо `CDN_URL` порожній, маршрут повертає `404`. Для вимкненої статті (`isActive = false`) відповідь теж `404`: вимкнення прибирає статтю з чату підтримки разом зі скріншотом. Сам файл у сховищі при цьому лишається публічним за своїм ключем (ключ містить UUID, і вгадати його не можна).

::: warning Правило: медіа чату підтримки лише з нашого CDN
Зображення й посилання, які бачить користувач у чаті підтримки, мають вести тільки на наш origin або на `CDN_URL`. Прямі посилання на S3-endpoint, presigned URL і сторонні хости заборонені: `img-src` у CSP дозволяє лише `'self'` і origin `CDN_URL`, і браузер перевіряє origin також після редиректу. Скриншоти, завантажені до цієї зміни без `public-read`, треба зробити публічними (ACL або політика бакета для префікса `knowledge-base/`), інакше CDN віддасть `403`.
:::

::: warning Об'єкти без `public-read`
Об'єкти, завантажені без `public-read` (наприклад, перенесені з іншого сховища), лишаються приватними, якщо бакет або префікс не відкриті політикою сховища чи CDN: їх треба перезалити або виставити ACL окремо.
:::

## Локальна розробка

У [`docker-compose.yml`](https://github.com/Blazheiko/vibe-template/blob/main/docker-compose.yml) є сервіс `s3`: SeaweedFS у режимі `weed mini` на порту `8333` (`make services-up` або `pnpm services:up` піднімає його разом із PostgreSQL, Redis і Mailpit). Бакет `S3_BUCKET` створюється на старті, ключ — `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` (dev-значення за замовчуванням `devaccesskey` / `devsecretkey`), а анонімне читання дозволене лише під `S3_BUCKET/S3_PREFIX/`, тож аватари й скриншоти відкриваються з `CDN_URL`. Для бекенда на хості пропишіть у `packages/backend/.env` (так само підказує [`.env.optional.example`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/.env.optional.example)):

```bash
S3_ENDPOINT=http://127.0.0.1:8333   # без схеми буде https://
S3_REGION=us-east-1
S3_BUCKET=vibe-template
S3_ACCESS_KEY_ID=devaccesskey
S3_SECRET_ACCESS_KEY=devsecretkey
S3_PREFIX=app
S3_DYNAMIC_DATA_PREFIX=uploads
CDN_URL=http://127.0.0.1:8333/vibe-template
```

Для локального endpoint path-style вмикається автоматично. Контейнер застосунку з профілю `app` отримує ті самі змінні з `docker-compose.yml` і пише в `http://s3:8333` через мережу compose.

CORS бакета описує [`corsS3.xml`](https://github.com/Blazheiko/vibe-template/blob/main/corsS3.xml): лише `GET` і `HEAD` з origin застосунку (placeholder `https://app.example.com` — замініть своїм). Усі завантаження й видалення йдуть через бекенд із серверними ключами, тож браузеру `PUT`/`POST` не потрібні. Приклад для кількох оточень — [`corsS3.prod.example.xml`](https://github.com/Blazheiko/vibe-template/blob/main/corsS3.prod.example.xml). Застосовується вручну до бакета, код ці файли не читає.

## Безпека

- Скриншоти KB і аватари публічні й віддаються через `CDN_URL`. `presignUrl` (TTL за замовчуванням 3600 с) у браузерних сценаріях не використовується: його host — S3-endpoint, якого немає в CSP `img-src`.
- `ACL: public-read` використовують обидва завантаження: аватари й скриншоти KB.
- Імена об'єктів генеруються сервером (`randomUUID`), тому клієнт не може обрати шлях або перезаписати чужий файл.
- Секрети `S3_*` зберігайте лише в оточенні, див. [Безпека](/backend/security#чекліст-для-production).
