# ADR 0010: шар даних фронтенду на власних composables

- **Статус:** прийнято 2026-12-16; реалізація — feat-462 (ядро), далі feat-464…466 (міграції).
- **Дата запису:** 2026-12-16.
- **Джерело:** план [`docs/plan/template-simplification-plan.md`](../plan/template-simplification-plan.md)
  (розділ «Ф6», відкрите рішення 4), task list
  [`docs/plan/template-simplification-f6-tasks.md`](../plan/template-simplification-f6-tasks.md).

## Контекст

Кожен екран зі списком сам тримає `loading`, `loadingMore`, `nextCursor`, лічильник покоління проти
застарілої відповіді і повтор при `invalid_cursor` (AdminUsers, AdminHistoryOnline, `useAuditLogQuery`,
`useActiveSessions`). `callApi(contract, …)` уже дає типи входу й відповіді з одного контракту (ADR 0005)
і не кидає винятків: повертає `ApiResponse`. Бракує тільки спільного керування запитом.

## Рішення

1. **Свої тонкі composables, без `@tanstack/vue-query`.** Нова залежність б'є по межах бандла (ADR 0005) і
   бюджету холодного старту `/login`; кеш між екранами шаблону не потрібен; адаптер над vue-query
   довелося б тримати узгодженим з `ApiResponse`, який не кидає.
2. **`useApiQuery(contract, input, options)`** читає один маршрут: `data`, `error`, `loading`, `refresh()`.
   **`usePagedList(contract, input, options)`** читає курсорний список: `items`, `extras`, `nextCursor`,
   `hasMore`, `loading`, `loadingMore`, `reload()`, `loadMore()`. Обидва стоять на `callApi` через один
   дозволений у коді каст (`callContract`), типи беруться з `CallInput<C>` і `ResponseOf<C>`.
3. **Гарантії ядра** (кожна — тест): один запит у польоті на місце виклику, застаріла або скасована
   відповідь нічого не змінює і не дає помилки, зміна входу скасовує попередній запит, `enabled = false` і
   зупинка scope його скасовують, `invalid_cursor` — один повтор першої сторінки без циклу, «ще» лишається
   при порожній сторінці з курсором. Поведінка за подіями — таблиця в `usePagedList.ts`.
4. **Помилка структурована:** `{ message, transportCode, reason }`, щоб екран відрізняв 503 від звичайної
   помилки; текст береться з `getResponseMessage`.
5. **Що композабли не роблять:** кеш між екранами, повтори запитів, оптимістичні оновлення, сортування,
   фільтрацію, керування URL. Фільтри й query string лишаються в екрана (`useAuditLogQuery`).
6. **Межі:** `usePagedList` обслуговує списки форми `{ items, nextCursor }`. Спеціалізовані сховища —
   `stores/notifications.ts` (пропуски між сторінками, `unreadCount`, захист після `markRead` / `readAll`) і
   чат підтримки — лишаються своїми; вони можуть брати `createRequestSlot` і `callContract`, якщо це
   справді скорочує код.
7. **Метадані першої сторінки.** Поле, яке контракт дає лише на першій сторінці (`current` у сесіях),
   перелічується в `firstPageExtras`: наступна сторінка з `null` його не стирає. Інші поля заміщує кожна
   сторінка.

## Наслідки

- Екран «список» пишеться як вхід (`query` без `cursor`) + шаблон; ручної пагінації в ньому немає.
- Нових runtime-залежностей немає; composables імпортуються лише з екранів, що вже в ледачих чанках.
- Фіксуємо: у разі, коли екрану потрібен кеш між маршрутами, це нове рішення (ADR), а не розширення цих
  composables.
