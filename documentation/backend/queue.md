---
sidebar:
    group: backend
    order: 255
---

# Черга задач

Черга виконує роботу «один раз, але надійно»: задачу ставлять у таблицю `jobs` (за потреби в тій самій транзакції, що й дані), а worker у процесі `app` бере її, виконує і повторює зі зростаючою затримкою, поки не вичерпає спроби. Задача переживає рестарт: вона в PostgreSQL, а не в пам'яті. Рішення й альтернативи — [ADR 0009](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0009-job-queue-on-postgres.md). Двигун — [`vendor/queue`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/vendor/queue), адаптер PostgreSQL, `enqueue` і реєстр — [`app/queue`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/queue).

Зареєстровані типи — листи застосунку: `auth.password-reset-request`, `email.password-reset`, `email.verify-registration`, `email.verify-link`, `email.notice` у базі й `oauth.verify-link` модуля `oauth` (слот `queue-jobs`). Що кожен робить і що означають його дубль чи `dead` для користувача — [Пошта → Листи через чергу](/backend/mail#листи-через-чергу).

::: warning Перед першим запуском
Усі задачі листів — `sensitive`, а заявка на скидання пароля хешує ключ дедуплікації, тож `QUEUE_PAYLOAD_KEYS` і `QUEUE_DEDUPE_KEY` тепер обов'язкові й у розробці: наявний `packages/backend/.env` без них не стартує (помилка старту підказує команду); `make env` чи `make queue-keys ARGS=--write` їх додає (див. [Ключі](#ключі)). Наявній базі потрібен ще `make db-migrate`: таблицю `jobs` створює міграція `…_queue_jobs`, і без неї кожна постановка падає, а листи не йдуть.
:::

## Черга чи розклад

|                    | Черга (`app/queue`)                                         | [Планувальник](/backend/scheduler) (`app/scheduler`) |
| ------------------ | ----------------------------------------------------------- | ---------------------------------------------------- |
| Що запускає задачу | `enqueue(...)` з коду (запит, інша задача)                  | розклад (`every`, `dailyAt`)                         |
| Скільки разів      | один раз на постановку, з повторами до `maxAttempts`        | щоразу за розкладом                                  |
| Дані задачі        | payload (JSON, перевірений схемою; за потреби зашифрований) | немає: задача сама знаходить рядки                   |
| Координація реплік | рядок `jobs`: `FOR UPDATE SKIP LOCKED`, `claim_token`       | Redis-lease `sched:lease:<name>`                     |
| Приклад            | надіслати лист скидання пароля                              | видалити прострочені токени                          |

## Задача черги

```ts
import { type } from '@arktype/type'
import { defineAppQueueJob } from '#app/queue/define-queue-job.js'
import { QueueJobError } from '#vendor/queue/job.js'

export const welcomeEmailJob = defineAppQueueJob({
    name: 'email.welcome', // сегменти через крапку, унікальне в реєстрі
    payload: type({ userId: 'string', to: 'string.email' }),
    maxAttempts: 5, // усього спроб, перша включно (1…100, за замовчуванням 5)
    timeout: '30s', // спроба переривається після цього (за замовчуванням 1m, не більше 1h)
    sensitive: false, // true: payload шифрується й очищається після done/dead
    backoff: { base: '5s', max: '10m' }, // затримка повтору (за замовчуванням)
    async handle(payload, ctx) {
        const sent = await mailer.send(payload.to, { signal: ctx.signal })
        if (sent === 'not_configured') {
            return { outcome: 'fail', retry: false, code: 'mail_not_configured' } // одразу dead
        }
        if (sent === 'transport_down') throw new QueueJobError('transport_error') // повтор
        return undefined // done
    },
})
```

Тип додається до реєстру [`app/queue/jobs/index.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/queue/jobs/index.ts); модуль додає свої типи у слот `// @module-slot queue-jobs` через `app/modules/<name>/queue-jobs.ts` (імпорт — у блоці під `// @module-imports`). Імена унікальні: `createQueueWorker` перевіряє це на старті. Тип, якого немає в реєстрі (модуль вимкнено, rolling deploy), ніколи не захоплюється: його рядки `pending` чекають, а worker на старті логує їхню кількість.

**Результат обробника:**

- нічого або `{ outcome: 'done', note? }` → `done` (`note`, наприклад `skipped_stale`, іде в лог);
- `{ outcome: 'fail', retry: false, code }` → одразу `dead` з `code` у `last_error`;
- throw → повторювана помилка: повтор через `base · 2^(attempt−1)` (не більше `max`, розкид ±20 %), а на останній спробі — `dead`. `QueueJobError(code)` задає код; інакше `handler_error`, а перевищення таймауту — `timeout`.

**Контекст `ctx`:** `id`, `attempt` (1…`maxAttempts`), `maxAttempts`, `signal` (таймаут, втрачена спроба, зупинка без очікування), `logger`, `completeIn(tx)`, `extend(ms)`.

### Транзакційне завершення

Обробник, чий результат — зміни в БД (видача токена, постановка дочірньої задачі), завершує задачу в тій самій транзакції. `ctx.completeIn(tx)` пише `done` лише поки спроба належить цьому worker'у; інакше `{ ok: false, reason: 'claim_lost' }`, і транзакцію треба відкотити. З `withTransactionResult` це робить `completeJobIn(ctx, tx)`, що повертає `Result.err(conflict('claim_lost'))`:

```ts
await withTransactionResult(async (tx) => {
    await tokenRepository.create(..., tx)
    await enqueue(childJob, payload, { tx })
    return completeJobIn(ctx, tx) // claim_lost → усе відкочується
})
```

Після коміту задача вже `done`: падіння worker'а одразу після нього не дає повтору, а перехоплена до коміту спроба не лишає змін.

## Постановка

```ts
import { enqueue } from '#app/queue/queue-service.js'

const result = await enqueue(welcomeEmailJob, { userId, to }, { tx, dedupeKey: userId })
// { enqueued: true, id } | { enqueued: false }
```

- **`tx`** — транзакція виклику (або будь-який виконавець таблиці): відкат не лишає задачі, коміт робить її видимою worker'ам. Без `tx` — окремий запит до БД.
- **`runAt`** — не раніше цього моменту (за годинником БД — коли настане).
- **`dedupeKey`** — щонайбільше одна відкрита (`pending` або `running`) задача цього типу з цим ключем. Ключ — до 200 символів (довший — throw до SQL) і порівнюється як є, тож передавайте нормалізоване значення (адресу — обрізану й у нижньому регістрі, як `normalizeEmail`). Дубль дає `{ enqueued: false }`: не throw і не `Result.err`, тож транзакцію виклику він не відкочує. Різні типи з однаковим ключем не перетинаються. Після `done` або `dead` ключ очищається, і його можна поставити знову. Ключ із персональних даних (адреса) тип позначає `dedupeHmac: true`: у таблиці лишається HMAC-SHA-256 з `QUEUE_DEDUPE_KEY`, а не сама адреса.
- Payload перевіряється схемою типу (невідповідність — throw: це помилка виклику) і ще раз перед кожним викликом обробника.
- `enqueue` пише завжди, незалежно від `QUEUE_ENABLED` цього процесу.

## Як працює worker

Worker стартує в `index.ts` після того, як сервер почав слухати (за `QUEUE_ENABLED`; інакше один рядок у лозі). Кожен прохід:

1. **Reap.** Рядки `running` з `locked_until` у минулому (worker упав або завис) будь-якого типу повертаються в `pending` через 1 с або, якщо спроб не лишилося, стають `dead` з `abandoned` — без виклику обробника.
2. **Claim.** До `QUEUE_CONCURRENCY − активні` готових `pending` зареєстрованих типів, найстаріший `run_at` першим, `FOR UPDATE SKIP LOCKED` (два worker'и ніколи не беруть один рядок і не чекають один одного). Claim збільшує `attempts`, видає новий `claim_token` і ставить `locked_until = now + timeout_ms + 10 с`.
3. **Виконання.** Кожна задача — під своїм таймаутом (`timeout_ms` рядка): `signal` спрацьовує на таймауті, до кінця `locked_until`, тож запас лишається на запис результату.

Повний batch — наступний прохід одразу, як звільниться місце; інакше пауза `QUEUE_POLL_MS`.

**Власник спроби.** Кожен перехід зі стану `running` (`done`, повтор, `dead`, `extend`) — `UPDATE … WHERE id = $id AND status = 'running' AND claim_token = $token`. 0 рядків означає, що спробу вже повернув reap і, можливо, захопив інший worker: результат відкидається, один `warn` «late result», двигун нічого не змінює.

**Облік спроб.** `attempts` зростає лише в claim, тож `1 ≤ attempts ≤ max_attempts`: за `maxAttempts: 1` обробник викликається рівно раз, за `3` — тричі. Спроба, що впала разом із worker'ом, врахована.

**Час.** Усі моменти — `timestamp` без поясу в UTC з годинника БД у самому запиті, `(clock_timestamp() AT TIME ZONE 'UTC')`, а не `now()` (той фіксується на початку транзакції). Затримку повтору рахує двигун, а `run_at` — БД.

### Доставка «щонайменше один раз»

Старий обробник може виконати побічну дію вже після того, як спробу перехопили, а збій між побічною дією і записом `done` дає повтор. `claim_token` захищає **стан задачі**, не зовнішні дії. Обробник або ідемпотентний (перевіряє стан перед дією), або документує можливий дубль.

## Чутливі payload

Тип із `sensitive: true` (сирий токен, адреса):

- payload шифрується спільним secret box ([`vendor/utils/crypto/secret-box.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/crypto/secret-box.ts), AES-256-GCM, той самий, що й для секретів TOTP) з AAD = ім'я типу: у таблиці `payload = {"v": 1, "ct": "<base64 iv|tag|ciphertext>"}`, id ключа — у `payload_key_id`. Шифротекст, перенесений у задачу іншого типу, не розшифровується (`dead`, `invalid_payload`);
- при `done` і `dead` `payload` і `payload_key_id` стають `NULL`; така `dead`-задача вручну не повторюється — повторіть дію, що її створила;
- `last_error` і логи — лише код із закритого переліку: `transport_error`, `mail_not_configured`, `invalid_message`, `invalid_payload`, `timeout`, `abandoned`, `handler_error`, `key_unavailable`, і id задачі. Текст винятку (помилка SMTP може повторювати адресу) не пишеться ніде. Для звичайних типів `last_error` — код і повідомлення через `scrub-error`.

### Ключі

- **`QUEUE_PAYLOAD_KEYS`** — список у форматі `MFA_ENCRYPTION_KEYS`: `k2:<base64 32 байти>,k1:<base64 32 байти>`. Перший шифрує, усі розшифровують (той самий парсер, [`key-list.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/crypto/key-list.ts)). Старі ключі лишаються, поки є задачі, зашифровані ними (`SELECT payload_key_id, count(*) FROM jobs WHERE payload_key_id IS NOT NULL GROUP BY 1`).
- **Ротація — у два кроки**, коли процесів кілька (репліки, rolling deploy): (1) усюди розгорніть список з новим ключем **останнім**, `k1:…,k2:…` — він ще нічого не шифрує, але кожен процес уже може його прочитати; (2) коли так працюють усі процеси, розгорніть `k2:…,k1:…`. `queue:keys --rotate` друкує список кроку 2; для кроку 1 поставте новий ключ у кінець. Якщо процес бере задачу з ключем, якого не має, він не вбиває її: рядок повертається в `pending` (`last_error = key_unavailable`, спроба не рахується, payload на місці) для процесу, що цей ключ має; у лозі — `warn` з id ключа.
- **`QUEUE_DEDUPE_KEY`** — один ключ (base64 32 байти) для HMAC ключів дедуплікації. Від ротації `QUEUE_PAYLOAD_KEYS` не залежить, тож задача, поставлена до ротації, і далі відсікає дубль. Не обертається: міняйте його лише тоді, коли немає задач `pending` і `running`.
- Обидва обов'язкові в production-like оточенні і щойно в реєстрі є `sensitive`-тип чи тип із `dedupeHmac` — незалежно від `QUEUE_ENABLED` (процес без worker'а все одно шифрує payload і рахує HMAC); перевіряє `validateRuntimeConfig()`.

```sh
pnpm --filter backend queue:keys            # надрукувати нові значення для незаданих ключів
pnpm --filter backend queue:keys --write    # записати їх у packages/backend/.env
pnpm --filter backend queue:keys --rotate --write  # новий ключ QUEUE_PAYLOAD_KEYS першим
pnpm --filter backend queue:keys --check    # перевірити обидва
```

`make env` і `make new-project` генерують обидва ключі для нового `.env`; у наявний `.env` `make env` дописує лише відсутні чи порожні ключі черги, нічого іншого не змінюючи (або `queue:keys --write`).

## Таблиця `jobs`

Міграція [`…_queue_jobs`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/drizzle/migrations), схема — `jobs` у [`database/schema.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/schema.ts). Колонки й індекси — у [Базі даних](/backend/database#черга-задач-jobs).

```text
pending ──claim──▶ running ──done──▶ done
   ▲                  │
   └──retry / reap────┤
                      └──fail / остання спроба / reap останньої──▶ dead
```

## Зупинка

`SIGTERM`/`SIGINT`/`SIGHUP` ([`vendor/start/shutdown.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/shutdown.ts)):

1. `queueWorker.pause()`: worker більше не захоплює задач (ті, що виконуються, тривають); задача, чий claim завершився вже після паузи, повертається в `pending` без зарахованої спроби.
2. `stopServer()` закриває сокет прослуховування й WebSocket. Новий запит на вже відкритому keep-alive з'єднанні отримує `503` і закриття з'єднання.
3. `drainHttp(SHUTDOWN_HTTP_DRAIN_MS)` чекає запити, що вже виконуються (за замовчуванням до 5 с): вони встигають зробити `enqueue` і відповісти, а з'єднання закривається з відповіддю. Незавершені на межі — один `warn` з кількістю.
4. `queueWorker.stop()`: активні задачі мають до 5 с, щоб завершитися й записати стан; незавершені лишаються `running`, і їх поверне reap, коли мине `locked_until`.
5. Пули PostgreSQL і Redis закриваються.

Неперехоплений виняток: пауза, без drain HTTP, worker зупиняється одразу з перериванням активних задач (їх поверне reap), процес виходить з кодом 1.

## Ручний повтор і retention

- `pnpm --filter backend queue:retry <id>` (`make queue-retry ARGS=<id>`) повертає `dead`-задачу звичайного типу в `pending` зі спробами з нуля. Для `sensitive` — відмова: payload очищено, повторіть дію, що створила задачу.
- Scheduler-задача [`queue-jobs-retention`](/backend/scheduler#задачі) щодня о 05:00 UTC видаляє `done`, старші за `QUEUE_DONE_RETENTION_DAYS`, і `dead`, старші за `QUEUE_DEAD_RETENTION_DAYS`. `pending` і `running` не чіпає.

## Змінні

| Змінна                      | За замовчуванням | Опис                                                                                                                                                                               |
| --------------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `QUEUE_ENABLED`             | `true`           | Чи запускає цей процес worker. `enqueue` пише завжди; з `false` задачі чекають процес, що його запускає.                                                                           |
| `QUEUE_CONCURRENCY`         | `4`              | Скільки задач цей процес виконує одночасно (1…5): задача під час запису тримає з'єднання основного пулу (10), тож черга бере щонайбільше половину, а решта лишається HTTP-запитам. |
| `QUEUE_POLL_MS`             | `1000`           | Пауза між проходами, що не знайшли готової задачі, мс (100…60000).                                                                                                                 |
| `QUEUE_PAYLOAD_KEYS`        | порожньо         | Ключі шифрування `sensitive`-payload (див. [Ключі](#ключі)).                                                                                                                       |
| `QUEUE_DEDUPE_KEY`          | порожньо         | Ключ HMAC персональних ключів дедуплікації (див. [Ключі](#ключі)).                                                                                                                 |
| `QUEUE_DONE_RETENTION_DAYS` | `7`              | Скільки днів зберігати `done` (1…3650).                                                                                                                                            |
| `QUEUE_DEAD_RETENTION_DAYS` | `30`             | Скільки днів зберігати `dead` (1…3650).                                                                                                                                            |
| `QUEUE_PURGE_BATCH_SIZE`    | `1000`           | Скільки рядків видаляє один DELETE `queue-jobs-retention` (1…10000).                                                                                                               |
| `SHUTDOWN_HTTP_DRAIN_MS`    | `5000`           | Скільки graceful-зупинка чекає HTTP-запити, що виконуються, мс (0…60000).                                                                                                          |

Читають [`config/queue.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/queue.ts) і [`config/shutdown.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/shutdown.ts); недійсне значення — помилка старту `Invalid queue configuration: ...` (для `SHUTDOWN_HTTP_DRAIN_MS` — `Invalid shutdown configuration: ...`).

## Як додати тип задачі

Покроково — skill [`.claude/skills/background-job`](https://github.com/Blazheiko/vibe-template/blob/main/.claude/skills/background-job/SKILL.md):

1. `defineAppQueueJob` у файлі фічі чи `app/shared/<domain>/` (обробник викликає сервіси, як контролер); тип модуля — у `app/modules/<name>/queue-jobs.ts`.
2. Запис у реєстрі `app/queue/jobs/index.ts` (або слот `queue-jobs` модуля).
3. `enqueue(job, payload, { tx })` там, де виникає робота; `sensitive` / `dedupeHmac` для персональних даних.
4. Обробник ідемпотентний або документує дубль; зміни в БД — через `completeIn(tx)`.
5. Тести: spec обробника (результати `done` / `fail` / throw) і PG-тест постановки в транзакції.
6. Документація сторінки домену в обох локалях.
