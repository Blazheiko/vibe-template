---
sidebar:
    group: packages
    order: 27
---

# Додати екран

`pnpm gen:screen <назва>` (або `make gen-screen ARGS=<назва>`) пише екран ресурсу, який створив [`pnpm gen:resource <назва>`](/backend/gen-resource): список рядків користувача, що увійшов, з формою створення й редагування та підтвердженням видалення. Це пара бекендового генератора, з тими самими іменами. Код: [scripts/gen-screen.mjs](https://github.com/Blazheiko/vibe-template/blob/main/scripts/gen-screen.mjs).

```bash
pnpm gen:resource products     # таблиця, міграція, API, контракт
pnpm gen:screen products       # екран над цим контрактом
pnpm gen:screen --remove products   # забирає екран, поки його не злито
```

Екран доступний за `/products` для користувача, що увійшов. Він підтримує ресурс таким, яким його пише `gen:resource` (`title` і `body`); якщо ви змінили ресурс, правте згенерований view вручну. Спершу потрібен `pnpm gen:resource <назва>`: без файлів контракту генератор скаже про це.

## Що він пише

| Частина екрана | Файл                                                                            |
| -------------- | ------------------------------------------------------------------------------- |
| View           | `packages/frontend/src/views/ProductsView.vue`                                  |
| Маршрут        | блок у `src/router/index.ts` (`/products`, `requiresAuth`)                      |
| Тексти         | група `products` у `src/locales/en.ts`, `uk.ts` і `pl.ts` (один набір із трьох) |
| Юніт-спека     | `src/views/__tests__/ProductsView.spec.ts`                                      |
| Mock e2e-спека | `e2e/mock/products.spec.ts`                                                     |

П'ять логічних частин (view, маршрут, три локалі як одна, дві спеки); власного composable немає, бо view бере спільні. Згенеровані файли й обидва блоки реєстрації мають маркер із SHA-256 того, що написав генератор, тому `--remove` бачить ручну правку й відмовляє (`--force-edits` забирає все одно).

## Як побудований view

У view немає власного коду запитів; він збирає будівельні блоки шару даних ([ADR 0010](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0010-frontend-data-layer.md)):

- список: [`usePagedList(productContracts.list)`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/composables/usePagedList.ts) читає першу сторінку, «Ще» — наступну, зміна даних читає першу сторінку знову, не ховаючи таблицю;
- таблиця: [`UiDataTable`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/components/ui/UiDataTable.vue) зі скелетоном під час завантаження, порожнім станом і «Ще»;
- форма: [`useApiForm(productContracts.create)`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/composables/useApiForm.ts) і те саме для `update`: `busy`, помилка форми, помилка кожного поля (`details.issues` сервера) під полем у `UiField`;
- видалення: `UiConfirmDialog`, потім `useApiForm(productContracts.remove)`.

Кожен запит іде через контракт із `shared/features/products/contract` (`callApi`), тож хибне тіло чи відсутній параметр шляху — помилка компіляції.

## Тексти

Слова екрана лежать у групі з назвою ресурсу в camelCase (`products`). Англійський текст — власні слова ресурсу; українські й польські блоки — каркас, у якому іменники — англійські слова в `«»`: перекладіть їх (`i18n:check` у `make check` падає на ключі, якого бракує в локалі, а не на неперекладеному). Кнопки беруть спільні `common.save`, `common.cancel`, `common.edit`, `common.delete`.

## Тести

- Юніт-спека мокає `callApi` і перевіряє список і «Ще», порожній стан, створення (з обрізаною назвою), помилку поля у відкритій формі, редагування з id і полями та видалення лише після підтвердження.
- Mock e2e-спека відповідає API через [`mockContract`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/e2e/mock/mock-contract.ts) (метод і шлях — з контракту, відповідь типізована ним) і проходить у браузері список, створення й видалення.
- Круговий шлях через бекенд і базу — live-набір (`pnpm --filter frontend test:e2e:live`); live-спеки генератор не пише, бо live-тест потребує ваших правил даних.

## Після генератора

1. Перекладіть слова в `«»` в українському й польському блоках.
2. Додайте пункт меню чи картку на дашборді, що веде на `/products`, якщо екрану це потрібно (меню генератор не змінює).
3. Запустіть `make check` і `pnpm --filter frontend test:e2e`.

У проєкті `base` і в `full` це працює однаково: екран використовує лише компоненти бази.
