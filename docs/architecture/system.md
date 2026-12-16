# Архитектура портала ВКР

Технический обзор портала «ВКР — Ваш кадровый ресурс». Быстрый постоянный
контекст — в [`../CLAUDE.md`](../../CLAUDE.md).

## Назначение

Внутренний портал для управления потребностью в персонале, кандидатами,
описанием вакансий и связанными кадровыми процессами. Только для
авторизованных сотрудников; самостоятельной регистрации нет.

## Общая архитектура

- **Next.js 16 App Router** с серверными и клиентскими компонентами.
- Точка входа портала — роут `/` ([`src/app/page.tsx`](../../src/app/page.tsx)):
  серверный компонент проверяет `getPortalSession()` и передаёт пользователя
  в `<PortalApp initialUser={session.user} />`. Без сессии — переход на `/login`.
- Портал — **SPA внутри одного роута**: разделы не имеют отдельных URL,
  переключаются клиентски по `activePage` из `PortalContext`.
- Стилизация: **CSS Modules** для компонентов портала + утилиты **Tailwind 4**
  в app-оболочке.

## Дерево основных папок

```
src/
  app/
    page.tsx                 # роут "/" — портал (server component)
    layout.tsx               # корневой layout, metadata, шрифты
    login/                   # /login — вход по логину и паролю
    403/                     # /403 — раздел закрыт для роли
    api/auth/                # login | logout | token
    api/contracts/           # список, скачивание, создание и удаление DOCX
    icon.svg                 # favicon (Next.js convention)
  proxy.ts                   # middleware: сессия, активность, права на раздел
  components/portal/
    PortalApp.tsx            # провайдер + оболочка + переключение разделов
    context/PortalContext.tsx
    layout/                  # Sidebar, Topbar, MobileTabBar
    ui/                      # Button, Badge, Panel, StatCard, Modal, Drawer,
                             #   Combobox, Icon, PageHead, ToastStack, …
    sections/
      OverviewSection.tsx    # заглушка «в разработке»
      vacancies/             # условия, паспорт ставок, скрипты
      contracts/             # договоры
      knowledge/             # база знаний
      staff/                 # график и контакты
      quality/               # контроль качества
      MarketingSection.tsx   # строки книги и итоги проектов
      AnalyticsSection.tsx   # карта Лавки из demand/
      NotificationsSection.tsx  # заглушка «в разработке»
      candidates/            # раздел «Кандидаты» (real-данные)
      demand/                # раздел «Потребность» (real-данные)
      addresses/             # раздел «Адреса» (real-данные)
      rates/                 # раздел «Ставки» (real-данные)
      settings/              # раздел «Настройки» (команда, роли, журнал)
  lib/
    auth/                    # roles (матрица прав), session, jwt, middleware
    portal/                  # constants (навигация), format, candidateOptions,
                             #   demandWindow, types, lavkaData
    imports/                 # разбор и проверка Excel, план записи
    contracts/               # каталог, шаблоны и сборка Word
    supabase/                # client, accessToken, env, репозитории, типы
supabase/
  migrations/                # SQL-миграции (источник истины схемы)
```

(Опущены `node_modules`, `.next`, `public/`, `*.module.css` и крупные
генерируемые файлы.)

## Маршруты

| URL | Файл | Доступ |
|-----|------|--------|
| `/` | `app/page.tsx` | Только авторизованные (иначе редирект на `/login`) |
| `/login` | `app/login/page.tsx` | Публичный |
| `/403` | `app/403/page.tsx` | Авторизованные: раздел закрыт для роли |
| `/api/auth/login` | route handler | Публичный (сам проверяет логин и пароль) |
| `/api/auth/logout` | route handler | Публичный (без сессии просто чистит cookie) |
| `/api/contracts` | route handler | Сессия, права `contracts`, проект и RLS |
| `/api/auth/token` | route handler | Только с действующей сессией |

Проверку сессии, активности пользователя и права на раздел выполняет
[`src/proxy.ts`](../../src/proxy.ts) → `lib/auth/middleware.ts` (в Next.js 16
middleware-файл называется `proxy`). Модель доступа —
[`../requirements/access-control.md`](../requirements/access-control.md).

## Layout

`PortalApp` → `PortalProvider` → `PortalShell`. Оболочка: `Sidebar` (навигация),
`Topbar` (профиль, поиск, командная палитра), `MobileTabBar` (мобильная
навигация), область контента с активным разделом, `ToastStack`.
`PortalProvider` привязан к `initialUser.id`. Для активного раздела
и каждой из трёх карточек (`RealCandidateDrawer`, `AddressDrawer`,
`RateDrawer`) используются отдельные `SectionErrorBoundary`. Карточка
монтируется при выборе записи.

## Контекст

[`PortalContext.tsx`](../../src/components/portal/context/PortalContext.tsx) —
единый клиентский стор (React Context + `useState`/`useCallback`/`useMemo`).
После восстановления маршрута (`routeReady`) данные запрашиваются
по мере необходимости.

1. **Кандидаты:** `realCandidates` + CRUD (`addRealCandidate`,
   `saveRealCandidate`, `archiveRealCandidate`, `restoreRealCandidate`),
   `selectedRealCandidateId`.
2. **Справочники:** `listOptions` + операции (`addListOption`,
   `renameListOption`, `setListOptionActive`, `reorderListOption`).
3. **Потребность (Supabase):** `demandRows` + `demandWindow` (окно дат по
   умолчанию — сегодня −14/+45 дней) + CRUD (`upsertDemandCell`,
   `deleteDemandCell`, `addDemandBulk`, `bulkSetDemandCells`),
   `refreshDemand`. Отдельно — метаданные строки проект+город+должность:
   `demandRowMeta` + `updateDemandRowMeta`, `refreshDemandRowMeta`
   (статус/комментарий, не привязаны к дате).
4. **Адреса (Supabase):** `addresses` + CRUD (`addAddress`, `saveAddress`,
   `archiveAddressRecord`, `restoreAddressRecord`, `duplicateAddressRecord`),
   `refreshAddresses`, `selectedAddressId` + `openAddressDrawer`/
   `closeAddressDrawer`. Один объект = одна карточка (в отличие от
   «Потребности», без матрицы по датам); дефицит и укомплектованность не
   хранятся — считаются в `addressMetrics.ts`.
5. **Ставки (Supabase):** `rateCards` + `rates` + CRUD (`addRate`,
   `saveRate`, `deleteRateRecord`, `saveRateCard`, `deleteRateCardRecord`),
   `refreshRates`, `selectedRateId` + `openRateDrawer`/`closeRateDrawer`.
   Два уровня: блок условий (`rate_cards`, «проект+город+юр. лицо») и
   строка тарифа (`rates`, должность внутри блока, FK с каскадом);
   join — в `rateMetrics.ts`, доход за смену/неделю/месяц не хранится.

6. **Вакансии.** Краткий список используется также базой знаний. Дерево
   выбранной вакансии загружается отдельно.

В контексте также живут `activePage`, тосты, `currentUser`, `can`,
`isVisible`, `canEdit`, `signOut` и плотность таблиц. Командная палитра может
запросить кандидатов, паспорт вакансии — ставки. Метаданные потребности
нужны также адресам. Список пользователей загружается в `TeamPanel`,
история ячейки — в `DemandHistoryDrawer`. Проверки ОКК, договоры, график
и строки маркетинга имеют локальное состояние.

> **Тех-долг:** контекст крупный (общее значение `value`). При росте —
> вынос доменов в отдельные хуки (`useRealCandidates`, `useListOptions`),
> сохраняя публичный API `usePortal()`. Пока не требуется.

## UI-примитивы

Общие компоненты в `src/components/portal/ui/` переиспользуются всеми
разделами: `Button`, `Badge`, `Panel`, `StatCard`, `Modal`, `Drawer`,
`Dropdown`, `Combobox`, `Icon`, `PageHead`, `StateViews`, `ToastStack`,
`CommandPalette`, `BrandMark`. Не дублировать их внутри разделов.

## Разделы портала

[14 разделов](../requirements/overview.md) перечислены в `NAV_ITEMS`.
`users` открывает панели внутри настроек. При восстановлении `/?section=…`
проверяется право просмотра. При отсутствии выбранного раздела используется
первый доступный по порядку меню. `visible` управляет показом пункта,
`can_view` — открытием, `can_edit` — изменением.

## Data-flow

```
UI (Section/*.tsx)
  → usePortal() (PortalContext)
    → repository (lib/supabase/*Repo.ts)
      → Supabase client (lib/supabase/client.ts)
        → JWT портала (/api/auth/token, 15 мин, кэш в accessToken.ts)
          → Postgres (RLS, права на операцию и охват строк)
```

Так устроен основной путь. Прямые обращения и серверная генерация
договоров рассмотрены в [описании бэкенда](backend.md). Чистая логика
фильтров и метрик не зависит от React и Supabase.

## Структура раздела «Кандидаты»

Оркестратор `CandidatesSection` держит состояние фильтров и модалки, берёт
`realCandidates` из контекста, прогоняет через чистую `filterCandidates`, считает
`calculateCandidateMetrics`, и композитит `CandidatesTable` + `AddCandidateModal`.
Карточку рисует `RealCandidateDrawer`. Подробности —
[`../src/components/portal/sections/candidates/README.md`](../../src/components/portal/sections/candidates/README.md).

## Структура раздела «Потребность»

Оркестратор `DemandSection` берёт `demandRows`/`demandWindow` из контекста,
прогоняет через чистые `filterDemandRows` → `listVisibleRows` →
`buildDemandMatrix` (`demand/demandAggregate.ts`), считает итоги
(`demand/demandMetrics.ts`), и композитит `DemandToolbar` + `DemandMatrix`
(→ `DemandProjectRow` → `DemandCityGroupRow` → `DemandPositionRow` → `DemandCell`) + `AddDemandModal`.
Показываются тройки проект + город + должность с записью в видимом
окне. Реализован дневной режим. Справочники — `candidate_list_options`.
Статус и комментарий в `staffing_demand_rows` относятся ко всей тройке
и не копируются при переносе значений. Чтение — `staffing_demand_effective`.
[Ключ ручной записи и импорт](../../src/components/portal/sections/demand/README.md).

## Структура раздела «Адреса»

Оркестратор `AddressesSection` берёт `addresses` из контекста, прогоняет через
чистую `filterAddresses` (поиск сразу по нескольким полям — адрес/метро/
район/город/координатор/руководитель объекта), считает
`calculateAddressMetrics` по двум отфильтрованным наборам до пагинации.
Вкладка «Архив» включает обнулённые карточки. В KPI архива попадают
только вручную архивированные. За текущую карточку отвечает `AddressDrawer`.

Проект/город/специализация — общие справочники с «Потребностью»/
«Кандидатами» (`candidate_list_options`). Подробности —
[`../../src/components/portal/sections/addresses/README.md`](../../src/components/portal/sections/addresses/README.md).

## Структура раздела «Ставки»

Оркестратор `RatesSection` берёт `rates`/`rateCards` из контекста, сводит их
в `RateWithCard[]` через `joinRatesWithCards` (`rateMetrics.ts`) — join на
клиенте, без дополнительных запросов, — прогоняет через чистую `filterRates`
(поиск сразу по нескольким полям: должность/проект/город/юр. лицо/
комментарий), считает `calculateRateMetrics`, и композитит `RatesDashboard` +
`RatesTable` + `AddRateModal`. Карточку рисует `RateDrawer` — одна карточка
показывает и строку тарифа, и условия её блока (`rate_cards`) с явным
предупреждением о числе ставок, которые их разделяют. Два уровня хранения,
не один: блок условий («проект+город+юр. лицо») отдельно от строки тарифа
(должность внутри блока), связаны настоящим FK с каскадом — в отличие от
`staffing_demand_rows`, которая связана с `staffing_demand` естественным
ключом без FK. Доход за смену/неделю/месяц не хранится — считается в
`rateMetrics.ts` из ставок и графика. Удаление — настоящее (`DELETE`), не
soft-delete, как у `staffing_demand`. Подробности —
[`../../src/components/portal/sections/rates/README.md`](../../src/components/portal/sections/rates/README.md).

## Источники данных

- В Supabase хранятся данные 12 рабочих разделов. Аналитика использует
  историю адресов и данные карточек. Маркетинг читает строки загруженной
  книги. Генератор договоров использует шаблоны из репозитория.
- «Обзор» и «Уведомления» используют `ui/SectionUnderDevelopment.tsx`.

**Mock-слоя в портале больше нет.** До C-7 существовали генераторы
`generateCandidates.ts`, `generateDemand.ts`, `random.ts` и `notifications.ts`,
а также словари `PROJECTS`/`RECRUITERS`/`CHANNELS` в `constants.ts` — все
удалены. Правило на будущее: раздел либо работает на реальных данных, либо
честно сообщает, что не готов. Промежуточного состояния «выглядит рабочим,
не будучи им» быть не должно.

## Зоны технического долга

- Крупный `PortalContext` (см. выше).
- Обзор и уведомления остаются в разработке. Плотность таблиц в настройках
  не сохраняется между загрузками.

- `/login` и `/403` дублируют брендблок (кандидат на общий `AuthShell`).
- Исходные значения в TS и SQL требуют синхронного изменения при расширении меню.
- Режимы «Неделя»/«Месяц» в «Потребности» не реализованы (осознанно
  отложены на следующий этап, см. `demand/demandAggregate.ts`).

Тех-долг фиксируется, но не исправляется «заодно» — только по отдельной задаче.

## Как добавить новый раздел

1. Создать папку `sections/<name>/` с оркестратором `<Name>Section.tsx`.
2. Подкомпоненты (таблицы, модалки, drawer) — отдельными файлами в той же папке.
3. Чистую логику — в `.ts`-файлы без React/Supabase.
4. Данные — через `PortalContext` (не обращаться к Supabase из компонента).
5. Зарегистрировать пункт в `NAV_ITEMS` (`lib/portal/constants.ts`) и ветку в
   `ActiveSection` (`PortalApp.tsx`).
6. Добавить раздел в `PortalPage` (`lib/portal/types.ts`) и **в обе матрицы
   прав**: `SECTION_ORDER`/`ROLE_PERMISSIONS` в `lib/auth/roles.ts` и
   `portal_section_order()`, `portal_role_sections()`, строки
   `portal_section_permissions` в SQL. Проверить `PAGE_TITLES`, стартовый
   раздел, RLS и тесты исходной матрицы.
7. Переиспользовать примитивы из `ui/`, не дублировать их.
