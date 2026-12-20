---
sidebar:
    group: first-day
    order: 10
    label: '1. Вступ'
---

# Вступ

**vibe-template** — це full-stack TypeScript-монорепозиторій-шаблон: фронтенд на Vue 3, високопродуктивний бекенд на uWebSockets.js і пакет `shared` зі спільними контрактами (схеми, enum-и, guards, відповіді), які використовуються з обох боків. Репозиторій організовано як [pnpm](https://pnpm.io/) workspace ([README.md](https://github.com/Blazheiko/vibe-template/blob/main/README.md), [pnpm-workspace.yaml](https://github.com/Blazheiko/vibe-template/blob/main/pnpm-workspace.yaml)).

Почніть зі схеми [архітектури застосунку](/guide/architecture), щоб простежити шлях від відкриття сторінки до відповіді сервера.

## Для чого він

Шаблон призначений для швидкого старту production-ready SPA-застосунків: замість того щоб щоразу будувати однаковий фундамент, ви починаєте з робочого застосунку. Частину можливостей шаблон дає як **[модулі](/reference/glossary#модуль)** — необов'язкові частини, які проєкт може не брати ([Модулі](/backend/modules)). Проєкт, створений з [профілем](/reference/glossary#профіль-шаблону) `base` (набір без модулів), їх не має; профіль `full` має всі, а модуль можна [додати пізніше](/guide/template-add).

### Що є в базовому профілі

- **Автентифікація** — вхід через email і телефон (SMS), [сесії](/reference/glossary#сесія), захист від [CSRF](/reference/glossary#csrf) (підробки запиту з чужого сайту) і [throttling](/reference/glossary#throttling) (обмеження кількості спроб входу й введення кодів). Двоетапний вхід: застосунок-автентифікатор ([TOTP](/reference/glossary#totp-код-автентифікатора)), [passkeys](/reference/glossary#passkey) і коди відновлення.
- **Безпека відповідей** — [CSP](/reference/glossary#csp) (Content Security Policy: заголовок, який каже браузеру, звідки сторінці можна завантажувати скрипти й стилі) та інші заголовки безпеки, CORS, ліміти запитів.
- **Real-time** — WebSocket-шар на uWebSockets.js: оновлення в реальному часі, двобічні повідомлення і [presence](/reference/glossary#presence) (облік того, хто з користувачів зараз онлайн).
- **Інше** — S3-сумісне файлове сховище (SeaweedFS локально), транзакційна пошта, i18n, центр сповіщень, ролі й дозволи, журнал дій і типобезпечний шар контрактів.

Готові продуктові флоу базового профілю: реєстрація й підтвердження email, логін/логаут (зокрема вихід з усіх пристроїв), зміна та скидання пароля, опційна телефонна автентифікація, сторінка акаунта з аватаром і активними сесіями, двоетапний вхід, центр сповіщень, адмін-зона (користувачі, хто онлайн, журнал дій, ролі) і карта маршрутів для зовнішнього [API Playground](/playground/) ([README.md](https://github.com/Blazheiko/vibe-template/blob/main/README.md)).

### Що додають модулі

Маніфести модулів лежать у [`modules/`](https://github.com/Blazheiko/vibe-template/tree/main/modules), профілі — у [`modules/profiles.json`](https://github.com/Blazheiko/vibe-template/blob/main/modules/profiles.json).

| Модуль    | Що додає                                                                                                                                                    |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `oauth`   | Вхід через Google, GitHub, GitLab і Facebook (`auth/oauth/:provider/redirect` і `/callback`)                                                                |
| `pwa`     | [PWA](/reference/glossary#pwa) (Progressive Web App: сайт, який встановлюється на пристрій як застосунок): Service Worker, офлайн-старт, пункт «встановити» |
| `push`    | Web Push: серверна доставка сповіщень у браузер, керування підписками; потребує `pwa`                                                                       |
| `ai`      | Промпти, облік токенів і провайдери OpenAI, xAI, Mistral                                                                                                    |
| `support` | AI-чат підтримки й база знань в адмінці; потребує `ai`                                                                                                      |
| `themes`  | Додаткові кольорові палітри                                                                                                                                 |
| `sentry`  | Звіти про помилки в Sentry з бекенду й фронтенду                                                                                                            |

Терміни сторінки зібрано в [глосарії](/reference/glossary).

### Кому підходить

- SaaS-дашборди та продукти з акаунтами, адмін-панелі з real-time активністю;
- PWA з автентифікацією, push і офлайн-режимом (модулі `pwa` і `push`);
- застосунки, яким із першого дня потрібні спільні контракти фронтенду й бекенду;
- **backend-only / API-сервіси**: пакет `frontend` можна прибрати, вимкнути роздачу статики (`SERVE_STATIC=false`) і обробку сесій/CSRF, а для ручного тестування API використовувати зовнішній [API Playground](/playground/).

Ймовірно, надмірний для статичних лендингів, serverless/edge-first застосунків і проєктів без автентифікації, БД та real-time.

## Стек

| Область           | Що використовується                                                                           |
| ----------------- | --------------------------------------------------------------------------------------------- |
| API               | uWebSockets.js, валідація маршрутів (arktype), WebSocket                                      |
| БД                | PostgreSQL, Drizzle ORM / drizzle-kit `1.0.0-rc.5` (міграції + seed)                          |
| Auth/безпека      | cookies, CSRF, CORS, throttling, CSP                                                          |
| Фронтенд          | Vue 3, Pinia, vue-router, vue-i18n, PWA (модуль `pwa`), Vitest, Playwright                    |
| Спостережуваність | Pino; Sentry (`@sentry/node`, `@sentry/vue`) — модуль `sentry`                                |
| Інтеграції        | S3 / SeaweedFS (`@aws-sdk/client-s3`), nodemailer; web-push і OpenAI / Mistral / xAI — модулі |

Джерела: [package.json](https://github.com/Blazheiko/vibe-template/blob/main/package.json), [packages/backend/package.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/package.json), [packages/frontend/package.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/package.json), [packages/shared/package.json](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/package.json).

Вимоги: Node.js, pnpm і TypeScript тих версій, що названо на сторінці [Toolchain](/reference/toolchain).

```mermaid
flowchart LR
  Frontend[Vue 3 SPA / PWA] -->|HTTP + WebSocket| Backend[uWebSockets.js backend]
  Frontend --> Shared[shared]
  Backend --> Shared
  Backend --> Postgres[(PostgreSQL)]
  Backend --> Redis[(Redis)]
  Backend --> S3[S3 / SeaweedFS]
  Backend --> SMTP[SMTP]
  Backend -.->|модуль ai| AI[AI providers]
  Backend -.->|модуль sentry| Sentry[Sentry]
```

::: tip Наступний крок
Це перша сторінка маршруту **«Перший день»** (меню ліворуч): покроковий шлях від локального запуску до створення власного проєкту через [`make new-project`](/guide/new-project). Далі — [Швидкий старт](/guide/getting-started): запуск локально і перший вхід.
:::

## Інші розділи

- [Початок роботи](/guide/getting-started)
- [Структура проєкту](/guide/project-structure)
- [Огляд бекенду](/backend/)
- [Скрипти](/reference/scripts)
