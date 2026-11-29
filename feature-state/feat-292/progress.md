# feat-292 · Власний діалог встановлення для Safari, без `@khmyznikov/pwa-install`

План: [`docs/plan/feat-292-plan.md`](../../docs/plan/feat-292-plan.md). Гілка `feat/fe-safari-install-dialog`. Старт: PR #956 (merge `28e05b2d`, `feat-281` → `cancelled`).

## Стан

| Задача                  | Стан                                                                                                                                                |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| T0 матриця й шлюз       | готово, шлюз пройдено (рішення власника), [`docs/plan/feat-292-t0/`](../../docs/plan/feat-292-t0/README.md)                                         |
| T1 визначення платформи | готово: `utils/apple-install.ts`, unit-таблиця UA                                                                                                   |
| T2 діалог               | готово: `AppleInstallDialog.vue` (Teleport → `UiModal`), i18n en/uk/pl                                                                              |
| T3 підключення          | готово: `usePwaInstallButton`, `MenuButton.vue`, `vite.config.ts`                                                                                   |
| T4 залежність і бюджет  | готово: пакет видалено, Lit не лишився (`pnpm why lit` порожньо); бюджет 144 500 B                                                                  |
| T5 тести                | unit готово; e2e `install-app-{webkit,chromium,firefox}.spec.ts`; повний `test:e2e` і `test:visual` — див. Evidence                                 |
| T6 серії WebKit         | не почато                                                                                                                                           |
| T7 документація         | документація обох локалей, `composables/README.md`, `frontend-tasks.md` — готово; ручна перевірка на пристроях — **не зроблено** (потрібен власник) |
| T8 завершення           | не почато                                                                                                                                           |

## T0 (підсумок, повна таблиця — `docs/plan/feat-292-t0/README.md`)

| Клітинка          | `main` як є                       | без імпорту                |
| ----------------- | --------------------------------- | -------------------------- |
| macOS S1 / S3     | 30 / 30 `self-open`               | 30 / 30 `ok`               |
| Linux S1 матриця  | 30 `self-open`                    | 29 `ok` + 1 `thread-block` |
| Linux S1 повтор 1 | 30 `self-open`                    | 30 `ok`                    |
| Linux S1 повтор 2 | 29 `self-open` + 1 `thread-block` | 30 `ok`                    |
| Linux S3          | 30 `self-open`                    | 30 `ok`                    |

**Справжнє зависання на `main` як є** (повтор 2, Linux S1, підтверджене `thread-block`): окрема проблема `main`, рідкісна (1 з 90 на кожному варіанті). Пропозиція окремої фічі: «WebKit: рідкісне блокування потоку сторінки після входу» — відтворення пробою T0 (Linux Docker, S1), зняти trace/профіль у момент `thread-block`. У `feat-292` не лагодиться.

## Холодний старт (`check-cold-start-budget.mjs`, `VITE_SENTRY_ENABLED=false`)

| `/login`, gzip JS + CSS   | en        | uk        | pl        |
| ------------------------- | --------- | --------- | --------- |
| `main` `f63529ff`         | —         | 179.7 KiB | —         |
| гілка без діалогу (замір) | 128 598 B | 138 571 B | 137 514 B |
| гілка                     | 131 591 B | 141 564 B | 140 507 B |

Внесок діалогу 2 993 B (2.92 KiB) < 3 KiB — лишається статичним (T4). `BUDGET_BYTES` 186 500 → 144 500.

## Спостереження: паралельний WebKit під навантаженням

Перший прогін нових e2e з 3 workers: 1 падіння WebKit (кнопка меню не з'явилась, знімка сторінки немає). Мінімальна проба (`/notifications` → «Open menu», WebKit, `--repeat-each 60 --workers=3`, навантаження машини 8–17 через тести іншого проєкту): гілка 10 і 25 падінь із 60, `main` з бібліотекою 10 і 32 — однаково, тобто середовище, а не зміна. Послідовно (`--workers=1`, як у CI) `install-app-webkit.spec.ts` × 10 — 60/60.

## Evidence of Completion

- `./init.sh` (install, `make check`, build) — exit 0: frontend 1138, backend 3989, api-playground 115, landing 103; `/login` 138.2 KB (uk) з 141.1.
- нові unit: `apple-install.spec.ts`, `AppleInstallDialog.spec.ts`, `usePwaInstallButton.spec.ts` — 38; `cold-start-budget.spec.mjs` — 8.
- e2e (mock) `install-app-*` — 9/9 (WebKit desktop й iPhone, Chromium desktop і Pixel 7, Firefox).
- `CI=1 pnpm --filter frontend test:e2e` (усі проєкти, workers 1) — 165 passed, 0 flaky.

## Notes for Next Session

- T6: серії S1/S2/S3 на остаточному коді (macOS і Linux Docker; контейнер прибрано після T0, команда — у `docs/plan/feat-292-t0/t0-series.sh`).
- T7: ручна перевірка на пристроях і назви пунктів меню Safari в uk/pl (зараз — за найімовірнішою локалізацією Apple, звірити).
