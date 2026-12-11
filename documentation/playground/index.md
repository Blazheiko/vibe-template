---
sidebar:
    group: packages
    order: 30
---

# API Playground

`packages/api-playground` — це Vue-застосунок для розробників: він завантажує опис маршрутів із backend і дає змогу вручну викликати HTTP- та WebSocket-маршрути. Це інструмент лише для локальної розробки. У production він не потрібен і не призначений для нього.

Як backend віддає опис маршрутів і коли endpoint `/doc/routes` взагалі доступний, описано в розділі [Маршрутизація](/backend/routing) і [Middleware](/backend/middlewares). Тут розглянуто саму клієнтську частину.

## Стек

За даними [`package.json`](https://github.com/Blazheiko/vibe-template/blob/main/packages/api-playground/package.json):

- Vue 3, `vue-router`, Pinia, `@vueuse/core`;
- Vite 7 з `@vitejs/plugin-vue` і `vite-plugin-vue-devtools`;
- Tailwind CSS 3 (PostCSS, autoprefixer);
- TypeScript `6.0.3`, перевірка типів через `vue-tsc`;
- workspace-залежність `shared`.

Скрипти: `dev`, `build` (`type-check` разом із `vite build`), `preview`, `typecheck`, `lint`, `lint:check`, `format`, `test` (`vitest run --allowOnly=false`; `.only` валить прогін, неочікуваний `console.error` валить тест, див. [Тестування](/backend/testing#неочікувании-console-error-у-тестах-frontend-і-api-playground)).

## Запуск

1. У `packages/backend/.env` має бути `APP_ENV=local` (як у шаблоні), `development` або `dev`: лише з ними бекенд віддає `/doc/routes` ([Маршрутизація](/backend/routing#коли-маршрут-є)).
2. З кореня репозиторію виконайте `make dev-playground` (`pnpm dev:playground`). Команда збирає `shared`, а потім паралельно запускає backend з `DOC_PAGE=true` і playground ([кореневий `package.json`](https://github.com/Blazheiko/vibe-template/blob/main/package.json)). Інші скрипти описано в [довіднику скриптів](/reference/scripts).
3. Відкрийте `http://localhost:5174`.

### Vite proxy

У [`vite.config.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/api-playground/vite.config.ts) dev-сервер слухає порт **5174** і проксіює запити:

| Префікс                                        | Ціль                                                                      | Примітка                                                                    |
| ---------------------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `/<API_PATH_PREFIX>` (за замовчуванням `/api`) | `http://<HOST>:<PORT>` бекенда (за замовчуванням `http://127.0.0.1:3000`) | `changeOrigin: true`, `ws: true` — HTTP і WS-ендпоінт `/<prefix>/websocket` |

Префікс, `HOST` і `PORT` беруться з бекендових змінних у shell або `packages/backend/.env`, як і для фронтенда ([одне джерело](/backend/configuration#одне-джерело-адреси-и-префікса-api)); власного префікса чи порту playground не має. WS-відповідь розпізнається за `id` очікуваного запиту ([протокол](/backend/websocket#протокол-повідомлень)), тож працює з будь-яким префіксом, і кілька запитів однієї події можуть бути в дорозі одночасно. Базовий URL для HTTP-викликів за замовчуванням порожній. Тому запити йдуть відносно origin dev-сервера і проходять через proxy. Його можна перевизначити змінною `VITE_API_BASE_URL` або в налаштуваннях UI ([`stores/api-settings.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/api-playground/src/stores/api-settings.ts)).

```mermaid
flowchart LR
    UI[api-playground :5174] -->|GET /api/doc/routes| P[Vite proxy]
    UI -->|HTTP /api/...| P
    UI -->|WebSocket /api/websocket| P
    P -->|http://127.0.0.1:3000| B[backend]
    B -->|httpRoutes, wsRoutes, pathPrefix| P
```

## Завантаження опису маршрутів

Функція `fetchRoutes()` у [`stores/api-doc.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/api-playground/src/stores/api-doc.ts) робить `fetch(apiUrl(baseUrl, 'doc/routes'))` ([`utils/api-path.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/api-playground/src/utils/api-path.ts)): `<baseUrl>/<API_PATH_PREFIX>/doc/routes`, з порожнім `baseUrl` — через proxy. Відповідь має форму `{ version, pathPrefix, httpRoutes, wsRoutes }` ([формат, версія 1](/backend/routing#формат-відповіді-версія-1)). Store об'єднує групи з однаковим префіксом, присвоює маршрутам числові `id` і будує для навігації плоскі списки з `fullUrl` (префікс + шляхи груп + `url`). Отриманий `pathPrefix` зберігається в налаштуваннях.

Серіалізацію на backend виконує [`serialize-routes.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/routing/serialize-routes.ts). Вона будує кожен вузол з явного переліку полів, тож хендлер, `validator`, `queryValidator` і `ResponseSchema` у відповідь не потрапляють. Замість валідаторів додаються:

- `inputSchema` — з `validator` (тіло запиту);
- `querySchema` — з `queryValidator`;
- `outputSchema` — з `ResponseSchema`;
- `bodyLimits` — лише для `post`/`put`/`patch`: список `{ kind, maxBytes }` для кожного типу з `allowedContentTypes` (за замовчуванням `["json"]`), бо ліміт залежить від `Content-Type` запиту. `[]` означає `allowedContentTypes: []`, і картка пише «No allowed body types». Обчислюється через `resolveMaxBodySize` у [serialize-routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/routing/serialize-routes.ts).

Кожна схема має форму `{ expression, fields[], jsonSchema? }` (тип `ArkSchema` у store). Решта полів, які використовує UI: `url`, `method`, `description`, `middlewares`, `rateLimit` / `groupRateLimit` (`{ windowMs, maxRequests }`), а для груп ще `prefix` і `group`. Детальніше про схеми див. [Валідація](/backend/validation).

Картка маршруту ([`ApiRoute.vue`](https://github.com/Blazheiko/vibe-template/blob/main/packages/api-playground/src/components/api/ApiRoute.vue)) показує метод, URL, middleware, схеми й rate limit. Якщо в маршруту немає власного ліміту, показується ліміт групи з позначкою `route`/`group`. Є також окрема сторінка маршруту `/route/:routeId` ([`router/index.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/api-playground/src/router/index.ts)).

## Будова інтерфейсу

Головна сторінка ([`ApiHomeView.vue`](https://github.com/Blazheiko/vibe-template/blob/main/packages/api-playground/src/views/ApiHomeView.vue)) має три колонки під шапкою `ApiHeader`:

| Колонка                | Компонент                                                                                                                                         | Що показує                                                            |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| ліва (від ширини `xl`) | [`SiteNavigation.vue`](https://github.com/Blazheiko/vibe-template/blob/main/packages/api-playground/src/components/navigation/SiteNavigation.vue) | дерево груп і маршрутів (`TreeGroup.vue`), перемикач HTTP / WebSocket |
| центральна             | `ApiGroup.vue` → `ApiRoute.vue`                                                                                                                   | групи та картки маршрутів                                             |
| права (від `xl`)       | [`OnThisPage.vue`](https://github.com/Blazheiko/vibe-template/blob/main/packages/api-playground/src/components/navigation/OnThisPage.vue)         | зміст сторінки з підсвіткою активного розділу                         |

На вужчих екранах навігацію дає `MobileNavigation.vue` (з `MobileGroupItem.vue`). `RouteGroupsMenu.vue` — меню груп. Окремий маршрут відкривається на `/route/:routeId` (`RouteDetailView.vue`).

## Що реалізовано

### HTTP-запити

Форма [`TestForm.vue`](https://github.com/Blazheiko/vibe-template/blob/main/packages/api-playground/src/components/api/TestForm.vue) містить:

- поля для path-параметрів: кожен `:name` у `fullUrl` замінюється введеним значенням;
- заголовки у форматі JSON (за замовчуванням `Content-Type: application/json`) з перевіркою JSON;
- тіло у форматі JSON, яке заповнюється заготовкою з `inputSchema`. Для `GET` і `DELETE` тіло не надсилається ([`utils/base-api.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/api-playground/src/utils/base-api.ts));
- тіло відповіді для будь-якого статусу: помилка (`400`, `401`, `403`, `409`, `429`, `5xx`) показується разом зі своїм JSON — `code`, `message`, `reason` відмови CSRF — а не лише числом статусу. Відповідь без тіла (`204`) чи не у форматі JSON — це успіх із порожніми даними, а не «мережева помилка»;
- генерацію еквівалентної `curl`-команди;
- повторні запуски: кількість запитів і кількість «потоків», зі статистикою часу відповіді (середній — середнє тривалостей запитів, мінімальний, максимальний) і кількістю успішних запитів. Межі — 1000 запитів на потік і 100 потоків — застосовуються в коді, а не лише в атрибутах поля: введене більше значення обрізається, порожнє чи нульове стає 1. Кнопка **Stop** завершує запуск після запитів, що вже в дорозі, і показує статистику того, що надіслано. Запуск виконує composable [`useLoadTest`](https://github.com/Blazheiko/vibe-template/blob/main/packages/api-playground/src/composables/useLoadTest.ts) (типи й підрахунки — у [`utils/load-test.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/api-playground/src/utils/load-test.ts)); прокрутку до відповіді й форматування тіла `TestForm.vue` ділить із `TestFormWs.vue` через [`utils/test-form-helpers.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/api-playground/src/utils/test-form-helpers.ts);
- перегляд відповіді: статус, заголовки, час, тіло.

Окремого редактора query-рядка немає. `querySchema` лише відображається в картці маршруту, тому query-параметри доведеться дописати в URL вручну.

### Глобальні налаштування

[`ApiSettingsModal.vue`](https://github.com/Blazheiko/vibe-template/blob/main/packages/api-playground/src/components/api/ApiSettingsModal.vue) і `stores/api-settings.ts` керують такими налаштуваннями:

- `baseUrl`, який зберігається в `localStorage`, і тимчасовий override на поточну сесію (він у `localStorage` не потрапляє);
- глобальні заголовки з перемикачем `enableGlobalHeaders`, які додаються до кожного HTTP-запиту. **Значення заголовків** (`Authorization`, `Cookie`, ключі API — це облікові дані, які розробник вводить, щоб перевірити API) зберігаються лише в `sessionStorage` (живуть одну вкладку), а не в `localStorage`, де вони пережили б вкладку і були б доступні кожному скрипту origin. Базова адреса, префікс і перемикач лишаються в `localStorage`. Значення, збережені в `localStorage` старою версією, ігноруються і стираються. У консолі журнал запиту показує `[redacted]` замість значень чутливих заголовків (`authorization`, `cookie`, `*token*`, `*api-key*`, `*secret*`); `console.log` вирізається з production-збірки, як і у фронтенді;
- скидання до значень за замовчуванням.

Окремих «середовищ» зі змінними немає. Тема (light/dark) теж зберігається в `localStorage` ([`useTheme.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/api-playground/src/composables/useTheme.ts)).

### Авторизація та сесія

Спеціальної логіки для автентифікації чи CSRF немає: CSRF-токен автоматично не отримується і не підставляється. `fetch` викликається без явного `credentials`. Через Vite proxy запити same-origin, тому браузер надсилає cookie за звичайними правилами. Потрібні заголовки (наприклад, токен) можна додати вручну в заголовки запиту або в глобальні заголовки. Для `POST`/`PUT`/`PATCH`/`DELETE` потрібні дві речі: заголовок `x-csrf-token` (значення `csrfToken` з відповіді `GET /api/main/init`) і дозволений origin. Браузер надсилає `Origin: http://localhost:5174`, а в dev бекенд за замовчуванням довіряє лише origin з `APP_URL` і `FRONTEND_URL`. Тому додайте playground у `packages/backend/.env`: `CSRF_ALLOWED_ORIGINS=http://localhost:5173,http://localhost:5174`, і перезапустіть бекенд ([CSRF простими словами](/guide/csrf)). Про механізми захисту на backend див. [Безпека](/backend/security).

### WebSocket

[`useWebSocketConnection.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/api-playground/src/composables/useWebSocketConnection.ts) разом із [`TestFormWs.vue`](https://github.com/Blazheiko/vibe-template/blob/main/packages/api-playground/src/components/api/TestFormWs.vue) і [`WebSocketModal.vue`](https://github.com/Blazheiko/vibe-template/blob/main/packages/api-playground/src/components/api/WebSocketModal.vue) підтримують:

- підключення за URL і токеном. Токен передається як subprotocol (`Sec-WebSocket-Protocol`);
- автозаповнення: якщо HTTP-відповідь містить `wsUrl` і `wsToken`, вони підставляються у форму підключення;
- надсилання повідомлень у форматі `{ event, id, timestamp, payload }`, де `event` — повний шлях WS-маршруту, а `id` — новий UUID кожного запиту. Відповідь зіставляється з запитом за `id`, діє тайм-аут. Кілька запитів з тим самим `event` можуть бути в дорозі одночасно;
- помилки запиту: відповідь сервера з `status: "error"` одразу показується як помилка з `error.code`, `error.message` і `details`; відсутність відповіді — як тайм-аут через 10 с. Жодне з них не показується як успішна відповідь;
- обробку закриття з'єднання: код `4001` вважається неавторизованим доступом, для кодів `4000–4099` перепідключення не виконується.

Протокол описано в розділі [WebSocket](/backend/websocket).

### Чого немає

Історії запитів і збережених запитів немає: стан форми ніде не зберігається.

## Типові проблеми

| Симптом                                                                    | Що перевірити                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| маршрути не завантажуються, `Failed to fetch` або 404 на `/api/doc/routes` | backend запущений на `:3000`; його запущено з `DOC_PAGE=true` і `APP_ENV` `local`, `development` або `dev` (`make dev-playground` або `APP_ENV=local DOC_PAGE=true make dev-backend`), інакше endpoint не реєструється; після зміни `PORT` чи `API_PATH_PREFIX` бекенду Vite перезапущено: proxy читає їх на старті (див. [Vite proxy](#vite-proxy))                                                                                                                 |
| HTTP-запити йдуть не туди                                                  | `VITE_API_BASE_URL` і `baseUrl` / override у налаштуваннях: порожнє значення означає «через Vite proxy»; `VITE_API_BASE_URL` поточної збірки має перевагу над збереженим `baseUrl`                                                                                                                                                                                                                                                                                   |
| WebSocket не підключається                                                 | URL і токен у формі підключення; токен береться з відповіді, що містить `wsUrl` і `wsToken`; закриття з кодом `4001` — токен недійсний                                                                                                                                                                                                                                                                                                                               |
| помилки CORS у консолі                                                     | запити йдуть повз proxy (заданий `baseUrl` на інший origin). Карта маршрутів так не завантажиться взагалі: `/doc/routes` не ставить CORS-заголовків, і `CORS_ALLOWED_ORIGINS` тут не допоможе — очистіть `baseUrl` (і `VITE_API_BASE_URL`), щоб запити йшли через same-origin proxy ([Маршрутизація](/backend/routing#коли-маршрут-є)). Для інших маршрутів у прямому режимі origin playground має бути в CORS-whitelist backend ([Безпека](/backend/security#cors)) |
| `POST` повертає `403` з `code: csrf_invalid`                               | `reason: origin_mismatch` — origin playground (`http://localhost:5174`) немає в `CSRF_ALLOWED_ORIGINS`; `reason: token_mismatch` — немає або застарів `x-csrf-token` (візьміть новий з `GET /api/main/init`)                                                                                                                                                                                                                                                         |

Кнопка **Test Connection** у налаштуваннях робить `GET <baseUrl>/<prefix>/ping` — liveness-маршрут бекенду (раніше вона била в неіснуючий `/health`); з порожнім `baseUrl` перевірка йде через Vite proxy. Тіло запиту в консоль не пишеться (там бувають паролі й токени); його видно на вкладці Network. Порожній WS-токен не передається як subprotocol. WS-адреса за замовчуванням виводиться з `baseUrl`: `http://` → `ws://`, `https://` → `wss://`. Повідомлення не ставляться в чергу: без відкритого з'єднання `sendMessage` нічого не надсилає, пише помилку в консоль і повертає `false`.

## Обмеження

- Тести — Vitest (`pnpm --filter api-playground test`): побудова URL під префіксом, `http`/`https` → `ws`/`wss`, `sendMessage` без з'єднання.
- Скрипт `build` існує (`vite build`), але production-розгортання playground у репозиторії не налаштоване. Застосунок розрахований на dev-сервер із proxy.
- У `packages/api-playground/docs/` лишились дві внутрішні нотатки — `ROADMAP.md` і `UI-UX-ANALYSIS.md`. Це ідеї та аналіз, а не опис фактичної поведінки.

::: danger Безпека
`DOC_PAGE=true` у production-like середовищі зупиняє старт бекенду. `/doc/routes` розкриває повну карту API: URL, middleware, схеми валідації та rate limits. Див. [Безпека](/backend/security) і [Маршрутизація](/backend/routing).
:::
