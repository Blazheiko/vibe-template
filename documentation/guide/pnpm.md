---
sidebar:
    group: guide
    order: 15
---

# Запуск через pnpm без Make

Це альтернативний шлях до [швидкого старту](/guide/getting-started). Потрібні Git, Node.js 24.22.2, pnpm 9 або новіший і запущений Docker з Compose. Якщо ви вже створили застосунок, відкрийте його папку та почніть із кроку 2.

## 1. Створіть проєкт із шаблону

Якщо папка шаблону вже є, перейдіть у неї. Інакше завантажте шаблон:

```bash
git clone https://github.com/Blazheiko/vibe-template.git
cd vibe-template
```

У папці шаблону встановіть залежності генератора й створіть проєкт. Назву `acme` можна змінити в обох останніх командах.

```bash
pnpm install
pnpm new-project --name acme --profile base
cd ../acme
```

## 2. Підготуйте застосунок

Генератор завершує роботу переліком команд Make. Кроки 2 і 3 — це той самий перелік у вигляді pnpm: `make setup` — це встановлення, `env-init.mjs` і `build:shared` нижче, `make services-up` — `pnpm services:up`, а `make db-create db-migrate` і `make db-seed` — скрипти `db:`.

Тепер ви в окремій папці `acme`. Встановіть залежності самого застосунку. Скрипт [env-init.mjs](https://github.com/Blazheiko/vibe-template/blob/main/scripts/env-init.mjs) створює `packages/backend/.env`, якщо його немає. Наявний файл він не переписує, лише дописує ключі черги (`QUEUE_PAYLOAD_KEYS`, `QUEUE_DEDUPE_KEY`), яких у ньому бракує. Значення, записані генератором, збережуться: у виводі буде `… .env already exists, left as is`.

```bash
pnpm install
node scripts/env-init.mjs
pnpm build:shared
```

## 3. Запустіть сервіси та створіть базу

Виконуйте команди по черзі. Дочекайтеся запуску контейнерів Docker. Остання команда додає демонстраційні облікові записи. **Що має з'явитися:** `Database "acme" created successfully.` після `db:create` і звіт сіду (`admin: inserted`, `admin TOTP: inserted (generated)` з рядками `secret:` і `otpauth:`, `user: inserted`). Секрет потрібен для входу демо-адміна — див. [Швидкий старт](/guide/getting-started#_1-створіть-власнии-застосунок).

```bash
pnpm services:up
pnpm --filter backend db:create
pnpm --filter backend db:migrate
pnpm --filter backend db:seed --demo
```

## 4. Відкрийте застосунок

Виконайте `pnpm dev` і залиште термінал відкритим. Перейдіть у браузері на `http://localhost:5173`. Для входу використайте `SEED_USER_EMAIL` і `SEED_USER_PASSWORD` з `packages/backend/.env`. У другому терміналі можна [перевірити відповідь бекенду](/guide/getting-started#_5-перевірка-health).

Натисніть Ctrl+C, щоб зупинити сервери розробки. Наступного разу запустіть `pnpm services:up`, якщо контейнери зупинені, а потім `pnpm dev`. Створювати проєкт повторно не потрібно.

### Коли збирати `shared`

- **Перше встановлення:** `pnpm build:shared` на кроці 2 збирає пакет один раз.
- **Щоденна робота:** збирати вручну не потрібно. `pnpm dev` збирає його перед запуском серверів, а потім сервери читають `packages/shared/src` напряму, тож достатньо зберегти файл.
- **Перевірки й продакшен:** `typecheck` і `lint` самі збирають `packages/shared/dist`. `pnpm build:shared` запускайте самі лише перед `vite build` або іншою командою, що читає `dist/`. Продакшен-збірки й Docker використовують `dist/`. Див. [Структура проєкту](/guide/project-structure).

[Довідник скриптів pnpm](/reference/scripts) містить команди для тестування й збірки.
