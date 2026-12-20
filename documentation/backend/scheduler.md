---
sidebar:
    group: backend
    order: 250
---

# Фонові задачі

Бекенд запускає задачі обслуговування за розкладом усередині процесу `app`. Роботу «зробити один раз» (лист, що має дійти, задача після запиту) ставлять у [чергу задач](/backend/queue#черга-чи-розклад), а не в розклад. Поки lease-ключ задачі не втрачено з Redis, задача не виконується паралельно сама з собою, скільки б реплік `app` не працювало. Розклад живе в коді, поруч із задачами, і покритий тестами. Задум і рішення — у внутрішньому плані [scheduler-plan.md](https://github.com/Blazheiko/vibe-template/blob/history-2026-12/docs/plan/scheduler-plan.md) (Р1–Р13) в архівному тезі `history-2026-12`. Код: [`app/scheduler/`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/scheduler).

## Задачі

| Задача                    | Розклад (UTC)          | Timeout | Що робить                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------- | ---------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth-token-cleanup`      | `{ dailyAt: '03:30' }` | `10m`   | Видаляє одноразові токени і SMS-челенджі, у яких `expires_at` раніше за `now − AUTH_TOKEN_RETENTION` (за замовчуванням `7d`), пачками по 1000 ([`features/auth/jobs.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/auth/jobs.ts)). Див. [Автентифікація](/backend/auth#чистка-прострочених-токенів).                                                                                                 |
| `llm-prompt-retention`    | `{ dailyAt: '04:00' }` | `10m`   | Очищає текст промптів у `llm_text_usage` (хеш, довжина й токени лишаються): за `AI_USAGE_STORE_PROMPTS=false` — весь текст, що лишився, за `true` — старший за `AI_USAGE_PROMPT_RETENTION_DAYS`; пачками по 1000 з часткового індексу ([`llm-prompt-retention.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/scheduler/jobs/llm-prompt-retention.ts)). Див. [AI](/backend/ai#що-журнал-зберігає-від-промпту). |
| `audit-events-retention`  | `{ dailyAt: '04:00' }` | `10m`   | Видаляє події журналу, у яких `occurred_at` раніше за `now − AUDIT_EVENTS_RETENTION_DAYS` (за замовчуванням 365 днів), пачками по `AUDIT_EVENTS_PURGE_BATCH_SIZE` ([`audit-events-retention.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/scheduler/jobs/audit-events-retention.ts)). Див. [Журнал дій](/backend/audit-log#строк-зберігання).                                                                |
| `notifications-retention` | `{ dailyAt: '04:30' }` | `10m`   | Видаляє сповіщення (прочитані й ні), у яких `created_at` раніше за `now − NOTIFICATIONS_RETENTION_DAYS` (за замовчуванням 90 днів), пачками по `NOTIFICATIONS_PURGE_BATCH_SIZE` ([`features/notifications/jobs.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/notifications/jobs.ts)). Див. [Центр сповіщень](/backend/notifications#строк-зберігання).                                              |
| `queue-jobs-retention`    | `{ dailyAt: '05:00' }` | `10m`   | Видаляє завершені задачі черги: `done`, старші за `QUEUE_DONE_RETENTION_DAYS` (7 днів), і `dead`, старші за `QUEUE_DEAD_RETENTION_DAYS` (30 днів), пачками по `QUEUE_PURGE_BATCH_SIZE` ([`queue-jobs-retention.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/scheduler/jobs/queue-jobs-retention.ts)). Див. [Черга задач](/backend/queue#ручнии-повтор-і-retention).                                         |

## Як це працює

Рушій планувальника — ядро ([`vendor/scheduler/`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/vendor/scheduler): `defineJob`, розклади, lease, стан, цикл); застосунок тримає лише задачі (`app/scheduler/jobs/`, `jobs.ts` фіч) і їх складання ([`app-scheduler.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/scheduler/app-scheduler.ts)). Рушій не імпортує нічого з `app/`.

- **Один цикл на процес.** Кожні `SCHEDULER_TICK` (за замовчуванням `30s`, кожне очікування відхиляється на ±20 %, щоб репліки не билися за lease щосекунди) планувальник обходить реєстр по порядку і виконує щонайбільше одну задачу за раз. Різні задачі все одно можуть одночасно виконуватися на різних репліках.
- **Lease на задачу.** Запуск бере `sched:lease:<job>` через [`withJobLease`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/scheduler/job-lease.ts) — оренду поверх [`redis-lease.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/redis/redis-lease.ts), яка сама продовжується, поки задача працює. Репліка, що застала його зайнятим, пропускає задачу (`skipped-locked`). Без Redis немає lease, і жодна задача не стартує (fail-closed); тік пропускається з одним `warn`.
- **Стан** — hash `sched:state:<job>`: `lastSuccessSlot`, `consecutiveFailures`, `nextRetryAt`, `lastRunAt`, `lastOutcome`, `lastDurationMs`. Він читається після взяття lease, а кожен запис — один Lua-скрипт, який спершу перевіряє, що lease досі належить тому, хто пише, тож колишній власник не перезапише стан нового.
- **Процес `app`.** `index.ts` запускає планувальник після того, як сервер почав слухати (за `SCHEDULER_ENABLED`), і зупиняє його до закриття пулів і Redis. `/ready` від нього не залежить.

## Розклади

Типізовані, без рядкового DSL ([`schedule.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/scheduler/schedule.ts)):

| Розклад                | Слоти                                                                                               | Обмеження                                                            |
| ---------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `{ every: '15m' }`     | Сітка UTC від епохи, `floor(now / interval) * interval`: `15m` дає :00/:15/:30/:45 на всіх репліках | Ціле число хвилин, щонайменше `1m`; доба ділиться на нього (не `7m`) |
| `{ dailyAt: '03:00' }` | Сьогоднішній `HH:MM` UTC, якщо він уже настав, інакше вчорашній                                     | `HH:MM` від `00:00` до `23:59`                                       |

Тижневі розклади і cron-синтаксис не підтримуються.

## Гарантії

- **Запускається останній актуальний слот.** Задача «due», якщо `lastSuccessSlot < currentSlot` і `now ≥ nextRetryAt`. Пропущені слоти згортаються в один запуск: після триденного простою добова задача виконається один раз, а не тричі. Виконання кожного слоту не гарантується.
- **Перший старт.** Без стану в Redis задача виконується один раз одразу для поточного слоту: для `dailyAt: '03:00'` о 01:00 це вчорашній 03:00, тож чистка не чекає до наступного ранку. Так само поводиться втрачений стан.
- **Невдалий запуск може повторитися.** `failed` і `timeout` збільшують `consecutiveFailures` і ставлять `nextRetryAt = now + min(1m × 2^(failures − 1), maxBackoff)`, де `maxBackoff` — `min(every, 1h)` для `every` і `1h` для `dailyAt`. Backoff спільний для всіх реплік. Успіх його обнуляє. Якщо стан записати не вдалося (Redis не відповів або lease уже не наш), процес тримає той самий backoff локально.
- **Перерваний запуск ніколи не є успіхом.** Якщо на момент завершення `run()` сигнал перерваний або перевірка власника відхилила запис успіху, `lastSuccessSlot` не записується, навіть коли `run()` повернув результат.

### Межі гарантій

- **Redis недоступний.** Задачі не стартують; процес працює далі. Задача, що виконується, дізнається про втрату через дедлайн lease, і наступний `checkpoint()` зупиняє її перед SQL-кроком.
- **Втрачено лише стан** (`sched:state:*`). Кожна задача виконається один раз одразу, як на першому старті, а backoff обнулиться. Перекриття немає: lease-ключі живі.
- **Втрачено lease-ключ** (`FLUSHALL`/`FLUSHDB`, failover на репліку без ключа, витіснення). Інша репліка може взяти новий lease, поки старий власник ще виконує SQL: **два запуски тієї самої задачі можуть перекритися**. Старий власник дізнається про це на наступному продовженні, і його наступний `checkpoint()` зупиняє задачу; його записи стану відхиляються. Тому кожна задача мусить бути **безпечною для одночасного запуску двох копій**, а не лише ідемпотентною. Redis застосунку мусить працювати з `maxmemory-policy noeviction`: за політики `volatile-*` чи `allkeys-*` lease-ключ можна витіснити.
- **БД змінено, а успіх не записано.** Слот лишається «due», задача виконається ще раз; для чистки це no-op.
- **Розклад змінився між версіями.** Новий поточний слот порівнюється з `lastSuccessSlot`, тож можливий додатковий запуск (перехід на рідший розклад від цього не захищає). Перейменована задача отримує новий стан і виконується як на першому старті; старий ключ `sched:state:<old>` лишається до ручного видалення.
- **Тривале блокування event loop.** Поки цикл подій заблоковано, таймери lease не спрацьовують, і ключ може протермінуватися. `checkpoint()` не дає почати новий SQL-крок після локального дедлайну, але не захищає запит, відправлення якого затрималося вже після `checkpoint()`. Межа перекриття не гарантується. Звідси заборона синхронної CPU-важкої роботи в задачах.
- **Годинники.** Слоти й `nextRetryAt` рахуються за `Date.now()` кожної репліки; розбіжність на кілька секунд лише зсуває запуск, а дублі слоту відсікає `lastSuccessSlot`.

## Результати і логи

Один запис pino на запуск: `job`, `slot` (ISO), `trigger` (`schedule` / `manual`), `dryRun`, `durationMs`, `matched`, `changed`, `outcome`, `category`.

| `outcome`                           | `category` | Лог, Sentry                               | Стан у Redis                        |
| ----------------------------------- | ---------- | ----------------------------------------- | ----------------------------------- |
| `ok`                                | `success`  | `info`                                    | `lastSuccessSlot`, backoff обнулено |
| `failed`                            | `failure`  | `error`, Sentry з тегами `job`, `outcome` | `consecutiveFailures + 1`, backoff  |
| `timeout`                           | `aborted`  | `error`, Sentry з тегами `job`, `outcome` | `consecutiveFailures + 1`, backoff  |
| `lease-lost`                        | `aborted`  | `warn`                                    | без змін                            |
| `shutdown`                          | `aborted`  | `info`                                    | без змін                            |
| `skipped-locked`, `skipped-backoff` | `skipped`  | `info`                                    | без змін                            |

## Зупинка

`scheduler.stop()` (зі `stopHandler` в `index.ts`, до зупинки сервера і пулів):

1. нових запусків не починає;
2. перериває поточну задачу (`outcome: shutdown`);
3. чекає її до drain (5 с). Якщо задача завершилася, lease звільняється. Якщо ні, SQL ще може виконуватися (один запит на основному пулі за замовчуванням триває до 12,5 с), тому lease **покидається** (`abandon()`): продовження зупиняються, але ключ живе до свого TTL, і жодна інша репліка не стартує посеред цього SQL. Lease задачі розраховано так, що після будь-якого пройденого `checkpoint()` ключ живе ще щонайменше найдовший запис у БД плюс секунду.

Помилка Redis під час звільнення чи `abandon()` логується як `warn` і не обриває решту shutdown.

## Як додати задачу

1. Оформіть роботу як метод **сервісу**: задачі викликають сервіси, як контролери, і ніколи не імпортують репозиторії (це перевіряє `layering.spec.ts`). Метод приймає `checkpoint` ([`Checkpoint`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/db/checkpoint.ts), поза задачами — `noCheckpoint`) і повертає [`PurgeCounts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/db/purge-counts.ts) (`{ matched, changed }`, при dry run `changed` = 0).
2. Опишіть задачу через [`defineJob`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/scheduler/job.ts) у `app/scheduler/jobs/<name>.ts` (задача фічі з [`app/features/<name>/`](/backend/architecture#фічі-app-features) — у її `jobs.ts`, який імпортує лише реєстр) і додайте її до реєстру в [`jobs/index.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/scheduler/jobs/index.ts). Задача [модуля](/backend/architecture#модулі-app-modules) (наприклад, `llm-prompt-retention` модуля `ai`) потрапляє до реєстру лише через `app/modules/<name>/jobs.ts`: його імпорт стоїть у блоці під `// @module-imports`, а масив задач — рядком у слоті `// @module-slot jobs`; прямий імпорт файлу задачі модуля в `jobs/index.ts` `layering.spec.ts` вважає помилкою:

```ts
import { defineJob } from '#vendor/scheduler/job.js'
import { exampleCleanupService } from '#app/shared/example/example-cleanup-service.js'

export const exampleCleanupJob = defineJob({
    name: 'example-cleanup', // kebab-case, унікальне: частина ключів Redis
    schedule: { dailyAt: '03:30' },
    timeout: '10m',
    run: (ctx) =>
        exampleCleanupService.purge({
            before: new Date(Date.now() - 7 * 86_400_000),
            dryRun: ctx.dryRun,
            checkpoint: ctx.checkpoint,
        }),
})
```

Контракт `ctx` (`{ signal, checkpoint, slot, dryRun, logger }`):

- **`checkpoint()` безпосередньо перед кожним SQL-кроком**, без `await` між викликом і запитом, і передається аж до циклу, що робить роботу. Він кидає, якщо сигнал перерваний (timeout, втрата lease, shutdown) або минув локальний дедлайн lease. Задача, що його не передає, після abort працює далі і тримає lease до TTL.
- `signal` — для очікувань, що приймають `AbortSignal`.
- Задача **ідемпотентна** (невдалий запуск повторюється) і **безпечна для двох одночасних копій** (див. межі вище): видаляйте чи оновлюйте пачками `… WHERE id = ANY(ARRAY(SELECT id … WHERE <умова> ORDER BY <індексована колонка умови> LIMIT n))`, ніколи не «прочитати, потім записати» без умови. На колонці умови потрібен індекс, а `ORDER BY` — саме по ній: тоді пачка читається з індексу і коштує `n` записів, скільки б інших рядків не було в таблиці. З `IN (SELECT … ORDER BY id LIMIT n)` планувальник PG може на кожну пачку сортувати всі рядки, що підходять під умову (виміряно в рев'ю feat-223). Зразок — [`expired-rows-repository.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/expired-rows-repository.ts).
- Без синхронної CPU-важкої роботи: вона блокує event loop uWS і таймери lease.

3. **Змінні задачі** (retention, розмір пачки) живуть в окремому модулі `config/<job>.ts`, який оголошує їхню [семантику порожнього значення](/backend/configuration#порожні-значення) і має `configError`, що його перевіряє [`validate-runtime-config.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/start/validate-runtime-config.ts), і в `.env.optional.example`. Модуль, який імпортують широко, як-от `config/auth.ts`, для цього не годиться: парсер тривалості (`parseScheduleDuration`) звертається до `metautil` під час завантаження модуля, і ламається кожен spec, що мокає `metautil` й імпортує цей конфіг (394 тести у feat-223). У `job:run` перевірка старту не виконується, тож сама задача відмовляється працювати з помилкою свого конфігу і нічого не змінює, а не бере значення за замовчуванням. Зразок — [`config/auth-token-cleanup.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/auth-token-cleanup.ts) і [`features/auth/jobs.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/auth/jobs.ts).
4. **Тести.** Юніт-тест задачі: межа, обчислена з конфігу, передача `checkpoint` і `dryRun`, відмова при помилці конфігу. [`jobs/index.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/scheduler/jobs/index.spec.ts) сам перевіряє межу lease Р13 для кожної задачі реєстру. PG-тест сервісу на справжніх таблицях:
    - змінюються лише рядки, що підходять під умову; рядки за кілька хвилин до і після межі показують, що вона проведена в правильний момент (зсув часової зони на години тест ловить) і чи порівняння строге;
    - цикл пачок, з малим розміром пачки;
    - `checkpoint`, що кидає після першої пачки: наступний запит не виконується;
    - dry run рахує ті самі рядки й нічого не змінює;
    - два запуски, що перекриваються, зведені разом [`race-barrier.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/test-support/race-barrier.ts): кожен рядок змінюється рівно один раз;
    - план: `EXPLAIN` самого запиту пачки з вимкненими `enable_seqscan` і `enable_sort` (тестові таблиці малі й без статистики) знаходить індекс і жодного сортування.

    Зразок — [`auth-token-cleanup.pg.test.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/auth/auth-token-cleanup.pg.test.ts). Його рядки прострочуються у 2000–2001 роках, тож рядки, які лишають інші тестові файли, ніколи не підпадають під умову.

5. **Документація** в обох локалях: задача в таблиці [Задачі](#задачі) і її змінні в розділі [Змінні](#змінні) на цій сторінці; змінні в [Конфігурації](/backend/configuration); сторінка домену (які таблиці задача змінює, що побачить користувач). Потім перевірка вручну: `job:run <name> --dry-run` на підготовлених рядках, потім без `--dry-run`: числа збігаються.

## Ручний запуск

```sh
pnpm --filter backend job:run <name> [--dry-run]
```

[`scripts/run-job.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/scripts/run-job.ts) бере той самий lease, що й плановий запуск, тож вони ніколи не працюють поруч, і виводить `matched` і `changed` (при `--dry-run` `changed` = 0). Стан розкладу (`lastSuccessSlot`, backoff) він не змінює і потребує Redis. Задача, вимкнена для розкладу (`SCHEDULER_DISABLED_JOBS`), вручну все одно запускається, з попередженням.

`pnpm` перетворює будь-який ненульовий код виходу на `1`. Де важливий точний код (обгортка cron, що повторює на `75`), запускайте сам скрипт: `pnpm --filter backend exec tsx src/scripts/run-job.ts <name>` у розробці, `node dist/scripts/run-job.js <name>` у зібраному образі.

| Код виходу | Значення                                                              |
| ---------- | --------------------------------------------------------------------- |
| `0`        | `ok`                                                                  |
| `1`        | `failed`, `timeout`, `lease-lost` або неправильний аргумент           |
| `75`       | зайнято: задача виконується деінде (`EX_TEMPFAIL`), спробуйте пізніше |
| `130`      | перервано (SIGINT/SIGTERM)                                            |

## Змінні

| Змінна                    | За замовчуванням | Опис                                                                                   |
| ------------------------- | ---------------- | -------------------------------------------------------------------------------------- |
| `SCHEDULER_ENABLED`       | `true`           | Чи запускає цей процес планувальник; `false` вимикає його на репліці.                  |
| `SCHEDULER_TICK`          | `30s`            | Як часто перевіряються задачі: тривалість від `5s` до `5m`.                            |
| `SCHEDULER_DISABLED_JOBS` | порожньо         | Імена задач через кому, які розклад пропускає. Невідоме ім'я зупиняє старт (опечатка). |

Змінні окремих задач:

| Змінна                           | Задача                    | За замовчуванням | Опис                                                                                                                                                                                                                                                                                                                                            |
| -------------------------------- | ------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AUTH_TOKEN_RETENTION`           | `auth-token-cleanup`      | `7d`             | Скільки зберігати одноразовий токен або SMS-челендж після `expires_at`; тривалість (`7d`, `12h`). Недійсне значення зупиняє старт сервера, а задача, зокрема через `job:run`, з ним не запускається ([`config/auth-token-cleanup.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/auth-token-cleanup.ts)). |
| `AI_USAGE_STORE_PROMPTS`         | `llm-prompt-retention`    | `false`          | `false`: задача очищає весь текст промптів, що лишився в таблиці; `true`: лише старший за retention ([`config/ai.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/ai.ts)).                                                                                                                                 |
| `AI_USAGE_PROMPT_RETENTION_DAYS` | `llm-prompt-retention`    | `30`             | Скільки днів тримати текст промпту, коли він зберігається. З помилкою конфігурації AI сервер не стартує, а задача, зокрема через `job:run`, не запускається.                                                                                                                                                                                    |
| `AUDIT_EVENTS_RETENTION_DAYS`    | `audit-events-retention`  | `365`            | Скільки днів зберігати подію журналу; ціле число, щонайменше 30. Недійсне значення зупиняє старт сервера, а задача з ним не запускається ([`config/audit-events-retention.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/audit-events-retention.ts)).                                                    |
| `AUDIT_EVENTS_PURGE_BATCH_SIZE`  | `audit-events-retention`  | `1000`           | Скільки рядків видаляє один DELETE задачі, від 1 до 10000.                                                                                                                                                                                                                                                                                      |
| `NOTIFICATIONS_RETENTION_DAYS`   | `notifications-retention` | `90`             | Скільки днів зберігати сповіщення; ціле число, щонайменше 7. Недійсне значення зупиняє старт сервера, а задача з ним не запускається ([`config/notifications-retention.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/notifications-retention.ts)).                                                      |
| `NOTIFICATIONS_PURGE_BATCH_SIZE` | `notifications-retention` | `1000`           | Скільки рядків видаляє один DELETE задачі, від 1 до 10000.                                                                                                                                                                                                                                                                                      |
| `QUEUE_DONE_RETENTION_DAYS`      | `queue-jobs-retention`    | `7`              | Скільки днів зберігати задачу черги в `done` (1…3650) ([`config/queue.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/queue.ts)).                                                                                                                                                                         |
| `QUEUE_DEAD_RETENTION_DAYS`      | `queue-jobs-retention`    | `30`             | Скільки днів зберігати задачу черги в `dead` (1…3650).                                                                                                                                                                                                                                                                                          |
| `QUEUE_PURGE_BATCH_SIZE`         | `queue-jobs-retention`    | `1000`           | Скільки рядків видаляє один DELETE задачі, від 1 до 10000.                                                                                                                                                                                                                                                                                      |

Змінні планувальника читає [`config/scheduler.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/scheduler.ts); недійсне значення — помилка старту `Invalid scheduler configuration: ...`. Див. також [Конфігурація](/backend/configuration#фонові-задачі).
