# ADR 0009: черга задач на PostgreSQL

- **Статус:** прийнято 2026-12-15; реалізація — feat-448 (двигун), перший споживач — feat-449 (листи).
- **Дата запису:** 2026-12-15.
- **Джерело:** план [`docs/plan/template-simplification-plan.md`](../plan/template-simplification-plan.md)
  (розділ «Ф5»), task list [`docs/plan/template-simplification-f5-tasks.md`](../plan/template-simplification-f5-tasks.md)
  (розділ «feat-448», «Контракт черги»).

## Контекст

Листи з одноразовими токенами (скидання пароля, підтвердження пошти) зараз надсилаються або
синхронно (збій SMTP визначає HTTP-відповідь), або `void`-викликом після відповіді (лист губиться при
рестарті). Потрібна задача, що переживає рестарт і повторюється, і яку можна поставити **в тій самій
транзакції**, що й дані (видача токена): або обидва записи, або жодного. Планувальник
(`vendor/scheduler`) — для періодичної роботи за розкладом, а не для задач «зробити це один раз»,
і його lease живе в Redis.

## Рішення

1. **Черга в PostgreSQL, без BullMQ/Redis.** Таблиця `jobs`; `enqueue(job, payload, { tx })` пише
   рядок у транзакції виклику, тож відкат не лишає задачі, а коміт робить її видимою worker'ам.
   Транзакційна постановка можлива лише в тій самій БД, що й дані; Redis-черга її не дає (потрібен
   outbox — та сама таблиця). Навантаження шаблону (листи, одиниці на секунду) PostgreSQL тримає з
   запасом.
2. **Розкладка шарів.** Двигун — у `vendor/queue` (`defineQueueJob`, інтерфейс `QueueStore`,
   шифрування payload, backoff, `createQueueWorker`), без SQL, без годинника БД і без імпортів з
   `app/` чи `database/` (core boundary, `layering.spec.ts`). PG-адаптер (`pgQueueStore`),
   `enqueue`, реєстр зі слотом `queue-jobs` і збірка worker'а — в `app/queue`. Тип виконавця
   транзакції — параметр `QueueStore<TExecutor>`, тож `vendor/` не знає Drizzle.
3. **Захоплення: reap + claim, `locked_until` + `claim_token`, не Redis-lease.** Кожен прохід
   спершу повертає прострочені спроби (`running` з `locked_until < now`) у `pending` після фіксованої
   затримки або, якщо спроб не лишилося, у `dead` (`abandoned`), потім захоплює готові `pending`
   зареєстрованих типів (`FOR UPDATE SKIP LOCKED`, `ORDER BY run_at`). Claim видає новий
   `claim_token` і ставить `locked_until = now + timeout_ms + запас`. Кожен перехід зі стану
   `running` (`done`, повтор, `dead`, продовження) — `UPDATE … WHERE id AND status = 'running' AND
claim_token = $token`; 0 рядків означає, що спробу перехоплено, і результат відкидається з одним
   `warn`. Таймаут обробника (`AbortSignal`) спрацьовує на `timeout_ms`, до `locked_until`.
4. **Облік спроб.** `attempts` збільшується лише в claim, тож після claim
   `1 ≤ attempts ≤ max_attempts`; спроба, що впала разом із worker'ом, врахована, а reap останньої
   ставить `dead` без виклику обробника.
5. **Час — `timestamp` без поясу в UTC**, як решта схеми, з годинником БД просто в запиті:
   `(clock_timestamp() AT TIME ZONE 'UTC')`, не `now()` (фіксується на початку транзакції). Двигун
   передає затримку повтору (backoff з jitter, інжектований random), а `run_at` рахує БД, тож розбіжність
   годинників сервера застосунку й БД на розклад не впливає.
6. **Доставка «щонайменше один раз».** Старий обробник може виконати побічну дію після
   перехоплення, а збій між побічною дією і `done` дає повтор. `claim_token` захищає **стан задачі**,
   не зовнішні дії: обробники ідемпотентні або документують можливий дубль. Обробник, чий результат —
   зміни в БД, завершує задачу в тій самій транзакції (`ctx.completeIn(tx)`; 0 рядків → `claim_lost`,
   транзакція відкочується).
7. **Шифрування `sensitive`-payload.** Спільний secret box (`vendor/utils/crypto/secret-box.ts`,
   AES-256-GCM; ним же шифруються секрети TOTP) з AAD = ім'я задачі; у таблиці —
   `{ "v": 1, "ct": "<base64 iv|tag|ciphertext>" }` і id ключа в `payload_key_id`. Ключі —
   `QUEUE_PAYLOAD_KEYS` у форматі `MFA_ENCRYPTION_KEYS` (`k2:<base64>,k1:<base64>`: перший шифрує,
   усі розшифровують; той самий парсер). Ротація за кількох процесів — у два кроки: спершу всюди
   `k1,k2` (новий ключ лише читає), потім `k2,k1`. Задача з ключем, якого процес не має, не
   вбивається: рядок повертається в `pending` без зарахованої спроби (`key_unavailable`), payload
   лишається для процесу з ключем; `invalid_payload` (одразу `dead`) — лише для шифротексту, що не
   відкривається своїм ключем (AAD, підміна), і невідповідності схемі. При `done` і `dead` payload і `payload_key_id` такої задачі
   очищаються, тож `dead`-задачу з `sensitive` вручну не повторити (`queue:retry` відмовляє).
   `last_error` і логи `sensitive`-задачі — лише код із закритого переліку, без тексту винятку.
8. **Дедуплікація.** Частковий унікальний індекс `(name, dedupe_key) WHERE dedupe_key IS NOT NULL
AND status IN ('pending', 'running')`; `enqueue` — `ON CONFLICT … DO NOTHING` →
   `{ enqueued: false }` (не throw і не `Result.err`, тож дубль не відкочує транзакцію виклику).
   Ключ із персональних даних — HMAC-SHA-256 з окремим стабільним `QUEUE_DEDUPE_KEY`: ротація ключа
   шифрування HMAC не змінює. `QUEUE_DEDUPE_KEY` міняється лише за порожніх `pending`/`running`.
   При `done` і `dead` `dedupe_key` очищається для всіх задач.
9. **Worker у процесі сервера.** `QUEUE_ENABLED` керує лише запуском worker'а; `enqueue` пише
   завжди. Ключі обов'язкові в production-like і щойно зареєстровано `sensitive`-задачу чи задачу з
   HMAC-дедуплікацією, незалежно від `QUEUE_ENABLED`. Окремий процес worker'а — коли знадобиться.
10. **Зупинка.** `queueWorker.pause()` (нових claim немає, поки запити дренуються) →
    `stopServer()` → `drainHttp(SHUTDOWN_HTTP_DRAIN_MS)` (за замовчуванням 5 с, у межах
    типового `stop_grace_period`; запити, що вже виконуються, встигають зробити `enqueue` і
    відповісти; нові на keep-alive з'єднаннях — `503` із закриттям) → `queueWorker.stop()` (активні
    задачі фіксують стан до межі drain, решту повертає reap) → `pool.end()`. Неперехоплений виняток:
    `pause()`, без drain, worker зупиняється з перериванням. Порядок кроків —
    [`vendor/start/shutdown.ts`](../../packages/backend/src/vendor/start/shutdown.ts).

## Розглянуті альтернативи

- **BullMQ на Redis.** Відхилено: немає постановки в транзакції даних (довелося б мати outbox у PG
  і перекладач), Redis став би сховищем із вимогами до збереження (AOF, `noeviction`), а шаблон
  тримає Redis як кеш і координацію.
- **Redis-lease планувальника для захоплення.** Відхилено: lease один на задачу-тип, а не на рядок;
  власник спроби має бути в тому самому рядку, що й стан, щоб перехід і перевірка власника були
  одним `UPDATE`.
- **`timestamptz` для `jobs`.** Відхилено, щоб не мати двох режимів часу в схемі; усі пули працюють
  з `TimeZone=UTC`, а SQL черги бере годинник БД.
- **`LISTEN/NOTIFY` замість опитування.** Відкладено: опитування `QUEUE_POLL_MS` (1 с) достатнє;
  `NOTIFY` можна додати поверх без зміни контракту.
- **Окремий процес worker'а.** Відкладено до потреби; таблиця й `QUEUE_ENABLED` вже це дозволяють.

## Наслідки

- Нова таблиця `jobs` (міграція `…_queue_jobs`), scheduler-задача `queue-jobs-retention`
  (`done` старші `QUEUE_DONE_RETENTION_DAYS`, `dead` — `QUEUE_DEAD_RETENTION_DAYS`).
- Нові змінні: `QUEUE_ENABLED`, `QUEUE_CONCURRENCY`, `QUEUE_POLL_MS`, `QUEUE_PAYLOAD_KEYS`,
  `QUEUE_DEDUPE_KEY`, `QUEUE_DONE_RETENTION_DAYS`, `QUEUE_DEAD_RETENTION_DAYS`,
  `QUEUE_PURGE_BATCH_SIZE`, `SHUTDOWN_HTTP_DRAIN_MS`. Production (`docker-compose-prod.yml`) без
  ключів не стартує; `make env` / `new-project` генерують їх, `queue:keys` створює й обертає.
- Наявний `packages/backend/.env` (`make env` його не перезаписує) потребує обох ключів, щойно
  з'явиться перша `sensitive`-задача (feat-449): `pnpm --filter backend queue:keys --write`.
- Сторінка [`documentation/backend/queue.md`](../../documentation/backend/queue.md); skill
  `.claude/skills/background-job`.

## Доповнення: листи через чергу (feat-449)

Усі вісім відправок пошти застосунку йдуть через чергу ([`documentation/backend/mail.md`](../../documentation/backend/mail.md#листи-через-чергу)).
Лист із токеном ставиться в транзакції видачі токена (`issueTokenLocked` з `afterIssue` під
`withTransactionResult`); публічне «забули пароль» ставить заявку `auth.password-reset-request`
для будь-якої адреси, а worker видає токен, ставить лист і завершує заявку (`completeJobIn`) в
одній транзакції.

**Гарантії «рівно одного листа» немає.** Лист пропускається (`skipped_stale`) лише за станом
токена на момент перевірки: токен можуть анулювати одразу після неї; дві спроби (після
перехоплення) можуть обидві побачити чинний токен; якщо SMTP прийняв лист, а `done` не записано,
лист піде ще раз із тим самим одноразовим посиланням. Простій, довший за TTL токена, чи вичерпані
спроби дають `skipped_stale` або `dead` без листа: користувач робить новий запит. `dead`-лист із
токеном вручну не повторюється (payload стерто).
