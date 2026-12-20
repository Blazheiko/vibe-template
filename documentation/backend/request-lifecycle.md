---
sidebar:
    group: backend
    order: 40
---

# Життєвий цикл запиту

Ця сторінка простежує шлях HTTP-запиту та WebSocket-з'єднання від старту процесу до відправки відповіді. Усе описане нижче реалізовано у `packages/backend/src/vendor/`; посилання ведуть на актуальний код.

## Старт сервера

[index.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/index.ts) у функції `start()`:

1. `validateRuntimeConfig()` — перевірка конфігурації (див. [/backend/configuration](/backend/configuration));
2. старт модулів у слоті `startup` (модуль `ai`: `promptService.load()`, див. [Модулі](/backend/architecture#модулі-app-modules));
3. `routesHandler(httpRoutes)` і `routesHandler(wsRoutes)` з [router.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/router.ts) розгортають групи у плоский список `RouteItem` (префікс `appConfig.pathPrefix`, злиття `middlewares`, успадкування `rateLimit`, витяг `:param` у `parametersKey`);
4. `createWsRoutesByUrl` будує таблицю WS-маршрутів (лише точний збіг URL, без `:param`);
5. `initServer(...)` з [server.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/server.ts) отримує маршрути й мапи middleware (`middlewares: appMiddlewares` з `kernel.ts`), викликає `configureWebsockets` і `configureHttp`, які передають обробникам мапу middleware їхнього транспорту, і `listen` (або `listen_unix`, якщо задано `unixPath`). Сервер запускається один раз на процес: другий виклик, під час запуску чи після нього, відхиляється до реєстрації будь-якого маршруту; невдалий `listen` остаточний: зареєстровані ним обробники лишаються на тому самому uWS-застосунку, тож наступний виклик відхиляється, а `src/index.ts` завершує процес. Токен прослуховування зберігається в `state.listenSocket`.

Сигнали `SIGINT`/`SIGHUP`/`SIGTERM` запускають `stopGracefully` ([`vendor/start/shutdown.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/shutdown.ts)): пауза worker'а черги, `stopServer` (закриття listen-сокета і всіх WS), `drainHttp` (запити, що вже виконуються, завершуються, до `SHUTDOWN_HTTP_DRAIN_MS`), зупинка worker'а [черги](/backend/queue#зупинка), `errorReporter.flush` (порт звітування), закриття пулу БД і Redis.

## Реєстрація HTTP-обробників

`configureHttp` реєструє: кеш статики (якщо `serveStatic`), кожен маршрут через `registerHttpRoute` (`server.get/post/put/patch/del`), і catch-all `server.any("/*")`, який:

- для `OPTIONS` при `corsConfig.enabled` відповідає `200` з CORS-заголовками (preflight);
- для невідомого шляху під `/<pathPrefix>/` повертає `404` `{ status: "error", code: "not_found", message: "Route not found" }`;
- для інших `GET` віддає статику (`staticHandler`), інакше — `404`.

`setCorsHeader` завжди пише `Vary: Origin`, а `Access-Control-Allow-*` — лише якщо `Origin` є в `corsConfig.allowedOrigins`.

`OPTIONS *` (asterisk-form, RFC 9112 §3.2.4) uWS теж передає в `any("/*")`, з `getUrl()` = `*`. Це не шлях під `/<pathPrefix>/`, тому L1 rate limit його не рахує, як і будь-який інший `OPTIONS` поза API: з `corsConfig.enabled` — `200` (з `Access-Control-Allow-*` лише для дозволеного `Origin`), без нього — `404`.

## Що uWS відхиляє сам

Частину запитів `uWebSockets.js` (`v20.72.0`, ядро `v20.81.0`) відхиляє сам: відповідає `400 Bad Request` з `Connection: close` і власним HTML-тілом без `Content-Length`, а потім закриває з'єднання. Нашого JSON-тіла помилки, CORS- (навіть для дозволеного `Origin` з увімкненим CORS) і security-заголовків у такій відповіді немає; формат закріплено тестами. Відмови бувають двох класів.

**До обробника** — наш код не виконується зовсім:

- request target з байтом поза видимим ASCII (сирий UTF-8 у шляху; закодований `%D0%BF` проходить як звичайно);
- `Host` з `/`, `?` або `#`;
- понад ~100 заголовків або керівний символ у значенні заголовка. Байти понад `0x7F` на **краях** значення uWS обрізає, як пробіли, а не відхиляє ([header-values.live.spec.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/network/header-values.live.spec.ts)).

**Після заголовків** — обробник маршруту вже викликано, і помилку uWS знаходить, коли наші мікрозадачі (middleware і контролер) уже виконались. Тому перевірка прапорця abort після читання тіла тут не допомагає: `onAborted` настає пізніше.

- `Content-Length` ≥ 2^56: uWS викликає обробник, а потім, ще до тіла, перериває запит (`onAborted`) і відповідає `400`. Для методів з тілом (`POST`, `PUT`, `PATCH`) контролер не запускається: такий `Content-Length` більший за будь-який ліміт тіла. `GET` і `DELETE` тіла не читають, тож їхній контролер **виконується** (з побічними ефектами), а клієнт отримує `400` від uWS.
- Трейлер після останнього chunk з голим LF: трейлери розбираються **після** тіла, тож `onData` уже віддав останній шматок, і контролер виконується за будь-якого розбиття на пакети. Клієнт отримує `400` від uWS, а якщо `0\r\n` прийшов окремо раніше за трейлер — навіть нашу відповідь, і лише потім закриття.

Наслідок той самий, що й коли клієнт обриває з'єднання посеред запиту: побічні ефекти звичайного запиту, відповідь губиться. Нашої відповіді `setHttpHandler` тоді не пише: перед `sendResponse` він бачить `abortSignal.aborted` і виходить, тож і помилки в лозі немає. Якщо ж наша відповідь пішла раніше за помилку (випадок з `0\r\n` вище), клієнт її отримує, а закриття настає після. Нового вектора це не дає: той самий клієнт міг надіслати валідний запит.

Поведінку бібліотеки закріплює [uws-native.transport.spec.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/uws-native.transport.spec.ts), її наслідки для наших маршрутів — [uws-parser.transport.spec.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/uws-parser.transport.spec.ts). Тест-клієнт, який перевіряє, хто закрив з'єднання, — `exchangeUntilClose` з [raw-http.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/test-support/raw-http.ts).

## Обробка HTTP-запиту (setHttpHandler)

```mermaid
sequenceDiagram
  participant Client
  participant UWS as "uWS route handler"
  participant H as "setHttpHandler"
  participant RL as "checkGlobalRateLimit + checkRateLimit"
  participant B as "readAndParseBody"
  participant MW as "executeMiddlewares"
  participant Ctl as "route.handler"
  Client->>UWS: HTTP request
  UWS->>H: res, req, route
  H->>H: res.onAborted, collectRequestMetadata (sync)
  H->>RL: ip, route (L1, then route limit)
  alt rate limit exceeded
    RL-->>Client: sendResponse (status from responseData)
  end
  H->>H: validateQuery
  H->>B: content-type check, limit, Content-Length check
  B->>B: readData (onData, stream limit), parse, validate
  H->>MW: context
  MW->>Ctl: next() chain
  Ctl-->>H: payload
  H-->>Client: sendResponse (JSON)
  Note over H,Client: any throw goes to handleError
```

Кроки у [server.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/server.ts):

1. **Відмова під час зупинки.** Після `stopServer()` запит, що ще надійшов (на keep-alive з'єднанні, яке закритий listen-сокет не завершує), отримує `503 service_unavailable` із `Connection: close`. Запит, що вже виконувався, рахується в `httpRequestsInFlight()`, відповідає як звичайно і теж закриває з'єднання; `drainHttp(timeoutMs)` чекає такі запити, обмежено в часі.
2. **onAborted.** Реєструється один раз; прапорець передається в `readData` через об'єкт `RequestAbortSignal`, бо в uWS `onAborted` — один слот. Після abort відповідь не пишеться.
3. **Метадані синхронно.** `collectRequestMetadata` до першого `await` збирає cookies (`parseCookies`), query, заголовки (`getHeaders`, без `cookie`, з валідацією `validateHeader`), параметри маршруту (`extractParameters` з `validateParameter`), IP (`getIP`), `content-type` і `bodyKind`. `hasBody` дорівнює `true` для `post`, `put` і `patch` (`BODY_METHODS` у [body-methods.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/body-methods.ts)); для `get` і `delete` тіло не читається.
4. **Rate limit до читання тіла.** Спершу `checkGlobalRateLimit` (L1: один бюджет на IP для всіх API-запитів, за замовчуванням 600 на хвилину), потім `checkRateLimit` ([http-rate-limit.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/rate-limit/http-rate-limit.ts)): ліміт маршруту, інакше групи, без ліміту — пропускає. Обидві перевірки синхронні, щоб не пропустити `onData`. API-404, preflight `OPTIONS` і `/<pathPrefix>/doc/routes` не проходять через `setHttpHandler`, але L1 для них викликається окремо. Деталі — [Обмеження частоти запитів](/backend/security#обмеження-частоти-запитів).
5. **Query.** `validateQuery` валідує query лише якщо в маршруті є `queryValidator`, інакше `httpData.query === null`.
6. **Тіло.** `readAndParseBody` (деталі нижче).
7. **Контекст і middleware.** Формується `HttpData`, `contextHandler` створює контекст; `executeMiddlewares` ([execute-httpMiddlewares.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/middlewares/core/execute-httpMiddlewares.ts)) виконує ланцюжок. Handler викликається, лише якщо всі middleware викликали `next()` і `responseData.status` у діапазоні 2xx. Після handler (і перед відправкою) сервер викликає `context.session.beforeSend`, якщо сесійний шар його задав: так відповідь не повертає cookie сесії, яку тим часом видалив інший запит (див. [Автентифікація](/backend/auth#redis-як-джерело-істини)).
8. **Відповідь.** `sendResponse` пише статус, `content-type: application/json` (лише коли є тіло), security-заголовки, заголовки й cookies з `responseData`, CORS; тіло — `makeJson(payload)`. Відповіді з порожнім payload — у розділі [Відповідь без даних](#відповідь-без-даних).

## Тіло запиту: типи і ліміти

`detectBodyKind` у [http-request-handlers.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/network/http-request-handlers.ts):

| Content-Type                                              | BodyKind                        | Ліміт (config/app.ts)    | Env                           | За замовчуванням |
| --------------------------------------------------------- | ------------------------------- | ------------------------ | ----------------------------- | ---------------- |
| `/^application\/json\s*(;\|$)/i`                          | `json`                          | `maxJsonBodySize`        | `APP_MAX_JSON_BODY_SIZE`      | 2 097 152        |
| `multipart/form-data…`                                    | `multipart`                     | `maxMultipartBodySize`   | `APP_MAX_MULTIPART_BODY_SIZE` | 52 428 800       |
| `application/octet-stream…`                               | `octet`                         | `maxOctetStreamBodySize` | `APP_MAX_OCTET_BODY_SIZE`     | 52 428 800       |
| `application/x-www-form-urlencoded…`, `text/plain…`, інше | `urlencoded` / `text` / `other` | `maxBodySize`            | `APP_MAX_BODY_SIZE`           | 2 097 152        |

Це глобальні ліміти за типом. Для JSON маршрут без власного ліміту отримує не всю стелю, а `APP_DEFAULT_JSON_BODY_SIZE` (100 KB); маршрут з `maxBodySize` може взяти більше, але не понад стелю. Маршрут може **звузити** ліміт свого типу опцією `maxBodySize` (байти, ціле число > 0; діє найменше з двох, розширити понад глобальний ліміт типу не можна; для multipart це все тіло, тобто файл плюс обгортка): так аватар обмежений 10 MiB + 64 KiB, скриншот KB — 5 MiB + 64 KiB. `maxBodySize` на маршруті методу без тіла або з некоректним значенням — помилка на старті (`routesHandler`).

Значення читаються через `parseSize` у [config/app.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/app.ts): лише додатне безпечне ціле число байт, інакше default (див. [Конфігурація](/backend/configuration#ліміти-тіла-запиту)). Ліміти маршрутів видно в playground (`bodyLimits`). JSON визначається регулярним виразом, тож `application/json; charset=utf-8` — це `json`, а `application/json-patch+json` — `other`.

Порядок у `readAndParseBody`:

1. Метод без тіла (`hasBody === false`) — тіло не читається, `payload = null`.
    - Маршрут з `signedInBeforeBody: true` (завантаження аватара; у модулі `support` — і скриншота бази знань) спершу перевіряє cookie сесії: один HMAC, без I/O ([signed-in-cookie.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/session/signed-in-cookie.ts)). Без коректно підписаної cookie **залогіненої** сесії (анонімна не рахується) відповідь — `401` із закриттям з'єднання, і жоден байт тіла не буферизується. Чи сесія ще існує, вирішує `session_web` уже після читання тіла. Без цього анонімний клієнт змушував сервер прочитати все завантаження, щоб відповісти `401`.
2. Немає `Content-Type`:
    - маршрут без `validator` — тіло не читається, `payload = null`;
    - маршрут з `validator`, є framing тіла (`Transfer-Encoding` або `Content-Length` не нуль; `0`, `00` тощо означають нуль байтів, [RFC 9110 §8.6](https://www.rfc-editor.org/rfc/rfc9110.html#section-8.6), а некоректне значення вважається тілом) — `UnsupportedMediaTypeError` з `receivedContentType: null` → **415** до читання тіла;
    - маршрут з `validator`, framing немає — тіло вважається порожнім і валідується як `{}` (так само, як порожнє JSON-тіло): обов'язкові поля → **422**, defaults схеми застосовуються.
3. `bodyKind` має бути в `route.allowedContentTypes` (за замовчуванням `["json"]`), інакше `UnsupportedMediaTypeError` → **415**. Наприклад, завантаження аватара оголошує `allowedContentTypes: ["multipart"]`.
4. Ранній відказ: якщо `Content-Length` — ціле число і більше ліміту (найменше з глобального за типом і `route.maxBodySize`), кидається `PayloadTooLargeError` → **413** без читання тіла. Пробіли навколо значення вже прибрав `getHeaders`. `Content-Length`, рівний ліміту, рано не відхиляється.
5. `readData` збирає чанки з `res.onData` і перериває читання з `PayloadTooLargeError`, щойно сума **перевищить** ліміт: тіло рівно в ліміт байтів проходить, ліміт + 1 — ні. Рахуються байти, не символи, і багатобайтовий UTF-8 символ може бути розрізаний між чанками. Це захищає від chunked-тіл і неправдивого `Content-Length`. На справжньому uWS клієнт отримує повну відповідь 413, не дочекавшись кінця свого тіла: і коли надіслано лише заголовки із завеликим `Content-Length`, і коли ліміт перевищено на неостанньому chunked-чанку ([http-body-limits.transport.spec.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/http-body-limits.transport.spec.ts)). Кожен чанк також зараховується до бюджету байтів «у польоті» (на процес і на адресу клієнта): понад бюджет — `503` або `429` із закриттям з'єднання, а зараховане повертається, коли читання завершується будь-яким способом ([Конфігурація](/backend/configuration)).
6. Парсинг: `json` → `JSON.parse` (тільки об'єкт, порожнє тіло → `{}`; невалідний JSON або не-об'єкт → `MalformedBodyError`, без уривка тіла в повідомленні), `multipart` → `getParts` з uWS (поля в payload, файли в `files`), `urlencoded` → `URLSearchParams`, `text` → рядок, `octet` → один файл (ім'я з `content-disposition` або `x-filename`).
7. Якщо є `route.validator` і payload — `validateRoutePayload`. Якщо валідатора немає, `payload` стає `null` (файли зберігаються). Парсер `octet` завжди повертає `payload: null` і файл у `files`, тому `validator` на `octet`-маршруті не викликається: контракт бінарних upload-маршрутів поки не визначено.

### Запит без `Content-Type`

Поведінка з кроку 2 — контракт API цього шаблону. RFC його не вимагає: за [RFC 9110 §8.3](https://www.rfc-editor.org/rfc/rfc9110.html#section-8.3) отримувач без `Content-Type` може вгадати тип або вважати вміст `application/octet-stream`. Шаблон обирає явну відмову, щоб не читати вміст невідомого типу і щоб маршрут з `validator` ніколи не отримав `payload = null`.

`Transfer-Encoding` вважається framing тіла, навіть якщо chunked-тіло виявиться порожнім ([RFC 9112 §6.3](https://www.rfc-editor.org/rfc/rfc9112.html#section-6.3)): рішення приймається до читання, тому порожній chunked-запит без `Content-Type` теж отримує 415.

| Запит до маршруту з `validator`                  | Відповідь                                      |
| ------------------------------------------------ | ---------------------------------------------- |
| без `Content-Type` і без тіла                    | валідація `{}`: 422 зі списком полів або успіх |
| без `Content-Type`, з `Content-Length > 0`       | 415, `details.receivedContentType: null`       |
| без `Content-Type`, `Transfer-Encoding: chunked` | 415, навіть якщо байтів немає                  |

Перевірити через `curl` (для запиту з тілом `-H 'Content-Type:'` прибирає заголовок, який `curl` сам додає до `-d`):

```bash
curl -X POST http://127.0.0.1:3000/api/auth/login                                              # 422
curl -X POST -H 'Content-Type:' -d '{"email":"a@b.c"}' http://127.0.0.1:3000/api/auth/login   # 415
```

## Відповідь без даних

Порожній payload — це лише `null` або `undefined`, які повернув handler; `false`, `0` і `""` — дані й серіалізуються в JSON. Правила `sendResponse` ([server.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/server.ts)):

| Ситуація                                   | Відповідь                                                |
| ------------------------------------------ | -------------------------------------------------------- |
| 3xx (включно з 304)                        | без тіла                                                 |
| статус 204 або 205                         | без тіла, навіть якщо payload є                          |
| 200 і порожній payload                     | **204 No Content**, без тіла                             |
| інший 2xx (201, 202, …) і порожній payload | той самий статус, без тіла                               |
| 4xx/5xx і порожній payload                 | `{ status: "error", code, message }`, `application/json` |
| інакше                                     | `makeJson(payload)`, `application/json`                  |

У відповіді без тіла немає `Content-Type`: `sendResponse` його не пише і пропускає `Content-Type` і `Content-Length` з `responseData.headers` (назва без урахування регістру), бо framing такої відповіді задає uWS. Інші заголовки, cookies, security-заголовки й CORS пишуться як завжди, тож дія без даних може ставити cookie у 204. 204 і 304 завершуються через `res.endWithoutBody()`, бо `res.end()` у uWS додає `Content-Length: 0`, а в 204 цього заголовка бути не може ([RFC 9110 §8.6](https://www.rfc-editor.org/rfc/rfc9110.html#section-8.6)); решта відповідей без тіла йде з `Content-Length: 0`. Статуси без тіла — за [RFC 9110 §15.3.5](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.3.5), [§15.3.6](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.3.6), [§15.4.5](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.4.5).

`code` для 4xx/5xx береться зі спільного `ErrorCode` (`shared/errors`) за таблицею в `buildStatusErrorBody` ([http-response-handlers.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/network/http-response-handlers.ts)): 400 `bad_request`, 401 `unauthorized`, 403 `forbidden`, 404 `not_found`, 409 `conflict`, 413 `payload_too_large`, 415 `unsupported_media_type`, 422 `validation_failed`, 429 `rate_limited`, 502 `upstream_error`, 503 `service_unavailable`, 504 `upstream_timeout`; інший 4xx — `bad_request`, інший 5xx — `internal_error`. `message` — reason phrase статусу з `node:http`, а без неї — `"Error"`. Middleware і `applyAppErrorStatus` ставлять payload самі, тож це правило — запасне для handler'а, що поставив статус помилки без тіла.

## Обробка помилок (handleError)

Виняток стає відповіддю через [`classifyError`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/network/errors/classify-error.ts): спільна класифікація для HTTP і WebSocket. Вона дає статус, `code`, `message`, `details`, HTTP-заголовки й рівень логу. `handleError` у `server.ts` лише логує результат і відправляє `{ status: "error", code, message, details? }`; WS-диспетчер і `onMessage` кладуть ті самі `code`/`message`/`details` у конверт `error`. Класи помилок наслідують [`HttpError`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/network/errors/http-error.ts) і самі описують свою відповідь, тож новий тип помилки не потребує змін у `server.ts`.

Порядок перевірок у `classifyError` фіксований: спершу недоступність Redis (`503`, `Retry-After: 1`, `sentrySkip`), потім `HttpError`, потім решта (`500`). Redis стоїть першим, бо `RedisUnavailableError` теж `HttpError`, і загальна гілка втратила б `sentrySkip`.

| Помилка                               | Статус             | `code`                                                                                                                                |
| ------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `PayloadTooLargeError`                | 413                | `payload_too_large` (+ `details.limit`, `details.contentType`)                                                                        |
| `MalformedBodyError`                  | 400                | `bad_request` (`message: "Malformed json body"`)                                                                                      |
| `UnsupportedMediaTypeError`           | 415                | `unsupported_media_type` (+ `details.receivedContentType`: рядок або `null`, `details.allowedKinds`)                                  |
| `ValidationError`                     | `error.statusCode` | `error.code`, `details.kind: "validation"`                                                                                            |
| `ParameterValidationError`            | `error.statusCode` | `error.code`, `details.kind: "parameter_validation"`                                                                                  |
| `RedisUnavailableError`               | 503                | `service_unavailable`, заголовок `Retry-After: 1`                                                                                     |
| `SessionVerificationUnavailableError` | 503                | `service_unavailable`, заголовок `Retry-After: 1`                                                                                     |
| `BodyBudgetExceededError`             | 503 або 429        | `service_unavailable` (бюджет процесу) або `rate_limited` (бюджет адреси клієнта), заголовок `Retry-After: 1`, з'єднання закривається |
| `SignInRequiredBeforeBodyError`       | 401                | `unauthorized`: маршрут з `signedInBeforeBody` без cookie залогіненої сесії, з'єднання закривається                                   |
| інше                                  | 500                | `internal_error` (текст помилки лише при `env === "local"`)                                                                           |

Відповідь на виняток зберігає те, що запит уже вирішив про сесію: cookie сесії, виставлена до збою (сесію могли вже замінити, наприклад під час логіну), пишеться після того самого `session.beforeSend`, що й у звичайній відповіді. Інші cookies, які обробник встиг виставити, відкидаються разом з його заголовками: вони належать результату, якого не сталося. CORS-заголовки ставляться завжди; Origin зчитується ще до розбору запиту, тож їх має й 400 за невалідний path-параметр. Без цього клієнт лишався б з cookie вже видаленої сесії, а браузер з іншого origin не міг би прочитати тіло помилки.

4xx (400, 413, 415, 422) логуються як `warn`, 5xx — як `error` з контекстом для Sentry. Недоступність Redis визначається й за сирими помилками ioredis rate-limit клієнта (`Command timed out`, `Stream isn't writeable` тощо), а голий код сокета (`ECONNREFUSED` від S3 чи БД) — це 500.

`RedisUnavailableError` ([redis-unavailable-error.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/network/errors/redis-unavailable-error.ts)) означає, що основний Redis-клієнт недоступний (з'єднання не `ready` або команда не вклалася в `REDIS_COMMAND_TIMEOUT_MS`). Відповідь — `503 service_unavailable` з `message: "Service temporarily unavailable. Try again later."` і `Retry-After: 1`; текст помилки ioredis у відповідь не потрапляє навіть при `APP_ENV=local`. Запис `logger.error` ("Request failed: Redis unavailable") лишається в stdout, але в Sentry не йде — див. [Observability](/backend/observability#відмова-redis). Сервісний шар (login, logout, WS-токен) дає той самий `503`: виняток Redis з сервісу не обгортається ([ADR 0004](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0004-result-for-expected-outcomes.md)) і доходить до `handleError`; [`classifyError`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/network/errors/classify-error.ts) перевіряє недоступність Redis першою гілкою і перетворює її на `503`. Формат тіла — `{ status: "error", code, message, details? }` (`sendErrorResponse`).

`SessionVerificationUnavailableError` ([session-verification-unavailable-error.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/network/errors/session-verification-unavailable-error.ts)) кидає `sessionHandler`, коли не вдалося звірити `userToken` сесії з `users.session_token` (БД недоступна). Відповідь така сама, `503 service_unavailable` з `Retry-After: 1`, без тексту драйвера: запит не обслуговується лише за записом сесії в Redis (див. [Відкликання сесій](/backend/auth#відкликання-сесіи)). На відміну від Redis-помилки, `logger.error` цього випадку йде і в Sentry: недоступність БД — інцидент.

## WebSocket: upgrade і повідомлення

Ендпоінт — `/<pathPrefix>/websocket` (`configureWebsockets`: `idleTimeout: 120`, `maxPayloadLength: 1 MB`, `maxBackpressure: 64 KB`, без компресії).

```mermaid
sequenceDiagram
  participant Client
  participant U as "handleUpgrade"
  participant Hooks as "WsAppHooks (app/start)"
  participant M as "onMessage"
  participant D as "ws-api-dispatcher"
  Client->>U: GET websocket, Sec-WebSocket-Protocol: token, appType
  U->>U: checkUpgradeRateLimit(ip)
  alt over the limit / limiter failed
    U-->>Client: 429 + Retry-After / 503
  end
  U->>U: checkToken(token)
  alt invalid format
    U-->>Client: 401 Unauthorized
  end
  U->>Hooks: onUpgrade(token)
  Hooks-->>U: UpgradeTokenResult (ok / missing / unavailable)
  U-->>Client: res.upgrade(userData)
  Client->>M: JSON message
  M->>M: message budget, validate envelope, route lookup
  M->>M: wsSessionHandler (ok / missing / unavailable)
  M->>D: message, userData
  D->>D: rate limit, validator, middlewares, handler
  D-->>Client: JSON response
```

- **Upgrade** ([ws-handlers.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/network/ws-handlers.ts), `handleUpgrade`): спершу ліміт upgrade за IP (`429`/`503`), потім токен: він передається першим значенням `Sec-WebSocket-Protocol`, друге — тип застосунку (`web`/`pwa`). Невалідний формат → `401`. Хук `onUpgrade` (у [app/start/index.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/start/index.ts) це `wsSessionAuth.verifyUpgradeToken`) повертає `UpgradeTokenResult`: `ok` з даними доступу, які кладуться в `userData`, `missing` → `401`, `unavailable` → `503` з `Retry-After: 1`.
- **Повідомлення** (`onMessage`): бінарне повідомлення закриває з'єднання з кодом `1003`; рядок `ping` → `pong` (у heartbeat власний бюджет); далі бюджет повідомлень, JSON валідується зареєстрованим валідатором конверта, і маршрут шукається за частиною `event` до `:`. Невідома подія → помилка `not_found` («Route not found») без читання сесії. Для відомого маршруту перевіряється сесія (`wsSessionHandler`): `missing` → `closeExpiredSession` (`unauthorized`, закриття з кодом `4001`), `unavailable` → `service_unavailable`, з'єднання лишається відкритим. Лише після `ok` повідомлення передається в [ws-api-dispatcher.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/ws-api-dispatcher.ts); сесію диспетчер не отримує.
- **Диспетчер**: бере маршрут із тієї самої таблиці, далі `checkRateLimitWs`, `validateRoutePayload` (якщо є `validator`), створює `WsContext` (без `session` і `auth`, користувач — `userData`), middleware і handler. Отже, сесію перевіряють до ліміту маршруту і валідації payload (детальніше — [WebSocket](/backend/websocket)); винятки класифікує той самий `classifyError`: помилки валідації → `validation_failed`, недоступність Redis → `service_unavailable`, решта → `internal_error`.

Про сесії, CSRF і автентифікацію — див. [Автентифікація](/backend/auth) і [Безпека](/backend/security).

::: info Поза рамками
Ліміти тіла задаються за типом тіла, маршрут може лише звузити їх опцією `maxBodySize` (див. [вище](#тіло-запиту-типи-і-ліміти)); WS-ліміт (`maxPayloadLength`, 1 MB) не налаштовується через env. Тіло `PATCH` читається; `DELETE` тіло свідомо не читає (див. [Роутинг → Методи і тіло запиту](/backend/routing#методи-і-тіло-запиту)).
:::
