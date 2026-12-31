# Portal VKR Documentation

[Обучение и редактор сценариев](requirements/training.md)

Документация портала **«ВКР — Ваш кадровый ресурс»** — внутренней системы
управления массовым подбором и аутсорсингом линейного персонала.

Это **единственный источник актуального контекста по проекту**. Если что-то
расходится между кодом и документацией — правится документация, а не
замалчивается расхождение.

## С чего начать

**Новому разработчику или AI-инструменту** — читать в этом порядке:

1. [`requirements/overview.md`](requirements/overview.md) — что это за продукт,
   роли, бизнес-процессы
2. [`architecture/system.md`](architecture/system.md) — как устроена система
3. [`tasks/current.md`](tasks/current.md) — что делается прямо сейчас
4. [`../CLAUDE.md`](../CLAUDE.md) — правила работы с этим репозиторием

**Перед изменением кода** дополнительно: требования затрагиваемого раздела,
[`database/schema.md`](database/schema.md) — если задеты данные, и
[`testing/checklist.md`](testing/checklist.md) — перед тем как сказать
«работает».

## Стек

- **Next.js 16** (App Router, Turbopack) + **React 19** + **TypeScript** (strict)
- **Supabase** — Postgres, API, RLS. Авторизация своя (`portal_users`),
  Supabase Auth не используется. Серверные маршруты `/api/auth/*` и `/api/contracts`
- **CSS Modules** для компонентов портала; **Tailwind 4** только в app-оболочке
- **Vitest** — логика, репозитории, отдельный прогон RLS
- **Vercel** — хостинг, автодеплой при пуше в `main`

## Карта документации

### Требования — [`requirements/`](requirements/)

| Документ | Содержание |
|---|---|
| [`overview.md`](requirements/overview.md) | Продукт целиком, роли, бизнес-процессы, границы системы |
| [`access-control.md`](requirements/access-control.md) | Пользователи, роли, права по разделам, вход и журнал действий |
| [`demand.md`](requirements/demand.md) | Потребность: правила матрицы, справочники, ограничения |
| [`addresses.md`](requirements/addresses.md) | Адреса: карточка объекта, KPI, вычисляемые показатели, ограничения |
| [`candidates.md`](requirements/candidates.md) | Кандидаты: модель, стадии, правила метрик |
| [`vacancies.md`](requirements/vacancies.md) | Редактируемые карточки вакансий, история и вложения |
| [`contracts.md`](requirements/contracts.md) | Договоры по шаблонам, реестр и скачивание Word |
| [`staff.md`](requirements/staff.md) | График и контакты, нормы и ёмкость команды |
| [`marketing.md`](requirements/marketing.md) | Маркетинг, группы проектов и стоимость лида |
| [`knowledge.md`](requirements/knowledge.md) | База знаний, редактор, разделы и корзина |
| [`rates.md`](requirements/rates.md) | Ставки: тарифы по проекту/городу/юр. лицу/должности, доход за смену/неделю/месяц |
| [`quality.md`](requirements/quality.md) | Контроль качества: чек-листы, шкалы, расчёт процентов, права |
| [`quality-analytics.md`](requirements/quality-analytics.md) | Контроль качества: показатели, их источники, возможные разрезы и чего в данных нет |
| [`analytics.md`](requirements/analytics.md) | Карта потребности Лавки и требования к плану и воронке |

### Архитектура — [`architecture/`](architecture/)

| Документ | Содержание |
|---|---|
| [`system.md`](architecture/system.md) | Общая архитектура, дерево папок, маршруты, data-flow |
| [`frontend.md`](architecture/frontend.md) | Соглашения клиентской части, состояние, стилизация, наложения |
| [`backend.md`](architecture/backend.md) | Слой данных, клиенты Supabase, репозитории, auth, аудит |
| [`decisions/`](architecture/decisions/) | ADR — принятые решения и их цена |

Архитектурные решения (ADR):

- [`ADR-001-database.md`](architecture/decisions/ADR-001-database.md) — Supabase как единственное хранилище
- [`ADR-002-auth.md`](architecture/decisions/ADR-002-auth.md) — Supabase Auth и RLS без ролей *(заменено на ADR-004)*
- [`ADR-003-state-management.md`](architecture/decisions/ADR-003-state-management.md) — единый React Context
- [`ADR-004-portal-auth.md`](architecture/decisions/ADR-004-portal-auth.md) — собственная авторизация портала, роли и права
- [`ADR-005-access-control-v2.md`](architecture/decisions/ADR-005-access-control-v2.md) — права разделов в базе: VISIBLE / VIEW / EDIT (текущее применение — [права](requirements/access-control.md))
- [`ADR-006-quality-score.md`](architecture/decisions/ADR-006-quality-score.md) — оценку проверки качества считает база, интерфейс только показывает

### База данных — [`database/`](database/)

| Документ | Содержание |
|---|---|
| [`schema.md`](database/schema.md) | Таблицы, поля, enum, индексы, триггеры |
| [`migrations.md`](database/migrations.md) | Правила изменения схемы, список миграций, backfill |
| [`policies.md`](database/policies.md) | RLS-политики и ограничения модели доступа |

### Задачи — [`tasks/`](tasks/)

| Документ | Содержание |
|---|---|
| [`current.md`](tasks/current.md) | Активные задачи |
| [`TASK-004-portal-auth.md`](tasks/TASK-004-portal-auth.md) | Переход на собственную авторизацию |
| [`TASK-005-addresses.md`](tasks/TASK-005-addresses.md) | Реестр адресов |
| [`TASK-006-ui-polish.md`](tasks/TASK-006-ui-polish.md) | Визуальный рефакторинг: токены, состояния, таблицы, дроверы |
| [`TASK-007-bulk-clear.md`](tasks/TASK-007-bulk-clear.md) | Массовая очистка потребности |
| [`TASK-008-rates.md`](tasks/TASK-008-rates.md) | Раздел «Ставки»: тарифы по проекту/городу/юр. лицу/должности |
| [`TASK-009-unify-projects.md`](tasks/TASK-009-unify-projects.md) | Единый список проектов на весь портал |
| [`TASK-010-vacancy-projects.md`](tasks/TASK-010-vacancy-projects.md) | Перенос описаний вакансий в БД |
| [`TASK-013-quality-control.md`](tasks/TASK-013-quality-control.md) | Раздел «Контроль качества»: чек-листы по проектам и проверка самоотказов |
| [`TASK-014-documentation.md`](tasks/TASK-014-documentation.md) | Сверка документации, кода и схемы |
| [`TASK-015-portal-audit.md`](tasks/TASK-015-portal-audit.md) | ТЗ на комплексный аудит портала и оценку готовности к выпуску |
| [`backlog.md`](tasks/backlog.md) | Отложенное, с приоритетами и оценками |
| [`completed.md`](tasks/completed.md) | Завершённое, с коммитами |
| [`TEMPLATE.md`](tasks/TEMPLATE.md) | Шаблон технического задания |

### Тестирование — [`testing/`](testing/)

| Документ | Содержание |
|---|---|
| [`strategy.md`](testing/strategy.md) | Что покрыто автотестами и почему именно это |
| [`checklist.md`](testing/checklist.md) | Чек-лист ручной проверки по разделам |

При каждой задаче применять [правила тестирования](testing/strategy.md#проверки-при-каждом-изменении)
и [аудит изменений](DEVELOPMENT.md#аудит-изменений). Для комплексных
и тематических проверок действует [регламент аудита портала](DEVELOPMENT.md#аудит-портала).

### История и разработка

| Документ | Содержание |
|---|---|
| [`changelog/CHANGELOG.md`](changelog/CHANGELOG.md) | Заметные изменения продукта |
| [`DEVELOPMENT.md`](DEVELOPMENT.md) | Практический workflow: запуск, env, проверки, коммиты |
| [`SETUP-NEW-MACHINE.md`](SETUP-NEW-MACHINE.md) | Перенос проекта на другой компьютер: что едет через git, что руками, чек-лист приёмки |
| [`SECURITY.md`](SECURITY.md) | Проверка зависимостей, реестр принятых исключений по уязвимостям |
| [`ROLLOUT-login-rate-limit.md`](ROLLOUT-login-rate-limit.md) | Пошаговый выкат защиты входа (C-3/C-4): три фазы, точки отката, чек-лист, ложноположительные проверки |
| [`ROLLOUT-jwt-signing-keys.md`](ROLLOUT-jwt-signing-keys.md) | Переход с HS256 на ES256 (C-5): Dashboard/Vercel до деплоя кода, откат, Definition of Done |
| [`ROLLOUT-project-access.md`](ROLLOUT-project-access.md) | Разграничение доступа по проектам (H-6): фазы A→D, read-only аудит покрытия, backup политик, проверка через PostgREST |
| [`ROLLOUT-rls-tests.md`](ROLLOUT-rls-tests.md) | Автотесты RLS-политик (H-13): архитектура (эфемерный Postgres в CI), почему не боевой проект, минимальный охват |
| [`ROLLBACK-access-control-v2.md`](ROLLBACK-access-control-v2.md) | Откат новой модели доступа (ADR-005, фазы A и C): порядок «сначала C, потом A», защита от неверного порядка, что теряется безвозвратно |
| [`AUDIT-2026-07.md`](AUDIT-2026-07.md) | Технический аудит, июль 2026 |
| [`AUDIT-2026-07-31.md`](AUDIT-2026-07-31.md) | Технический аудит перед production-релизом, 31 июля 2026 |
| [`AUDIT-2026-08-19-quality.md`](AUDIT-2026-08-19-quality.md) | Аудит раздела «Контроль качества»: реестр проблем, roadmap по фазам, Definition of Done |
| [`ROADMAP-1.0.md`](ROADMAP-1.0.md) | План доведения до версии 1.0 |

Документация отдельных разделов лежит рядом с кодом:
[`sections/demand/README.md`](../src/components/portal/sections/demand/README.md),
[`sections/addresses/README.md`](../src/components/portal/sections/addresses/README.md),
[`sections/candidates/README.md`](../src/components/portal/sections/candidates/README.md),
[`sections/contracts/README.md`](../src/components/portal/sections/contracts/README.md),
[`sections/staff/README.md`](../src/components/portal/sections/staff/README.md),
[`sections/knowledge/README.md`](../src/components/portal/sections/knowledge/README.md),
[`sections/vacancies/README.md`](../src/components/portal/sections/vacancies/README.md),
[`sections/rates/README.md`](../src/components/portal/sections/rates/README.md),
[`sections/settings/README.md`](../src/components/portal/sections/settings/README.md),
[`sections/quality/README.md`](../src/components/portal/sections/quality/README.md).

## Текущее состояние проекта

Срез `dcca0f4` от 16 декабря 2026. Состояние кода и метаданных базы
не подтверждает выпуск конкретной версии на Vercel.

- Из 14 пунктов меню только **Обзор** и **Уведомления** показывают
  «Раздел в разработке». Демонстрационные показатели удалены (C-7).
- В **Адресах** история потребности по дням хранится отдельно от карточки.
  Полной истории полей карточки и ставок нет. Документы адреса — внешние ссылки.
  **Договоры** сохраняют созданные DOCX в БД.

- **Список проектов — один на весь портал** (`candidate_list_options`,
  `list_type = project`): расширяется в «Настройки → Списки → Проекты» без
  миграции и деплоя, одинаково виден в «Кандидатах», «Потребности»,
  «Адресах» и «Ставках» (TASK-009). Enum `candidate_project` в схеме
  остался, но больше не используется ни одной колонкой.
- Роли и права по разделам приходят из БД. [Доступ по проектам](requirements/access-control.md)
  и дополнительная видимость адресов зависят от таблицы и пользователя.
- Общей подписки Realtime нет. Матрица видимости и карта Лавки периодически
  перечитывают данные, остальные экраны обновляются по своим событиям.
- [Журнал БД и каталог миграций](database/migrations.md) расходятся.
  Успешная сборка приложения не подтверждает воспроизводимость базы.

## Правила обновления документации

1. **Документация обновляется вместе с кодом, в том же коммите.** Отдельный
   коммит «обновить доки потом» на практике не случается.
2. **Изменилось поведение — правится соответствующий `requirements/*.md`.**
3. **Изменилась схема — правятся `database/schema.md` и `migrations.md`.**
   Схема в документации должна соответствовать применённым миграциям.
4. **Принято значимое техническое решение — заводится новый ADR.**
   Существующие ADR не переписываются: если решение отменено, ставится статус
   «заменено на ADR-XXX».
5. **Не создавать файлы-заглушки.** Пустой раздел с заголовком хуже его
   отсутствия: он выглядит как документация, но контекста не даёт.
6. **Известные ограничения проговариваются явно.** Документ, который
   описывает только то, что работает, вводит в заблуждение и стоит дороже,
   чем его отсутствие.
7. **Завершённые задачи переносятся в `completed.md`, а не удаляются** — они
   объясняют, почему код устроен так, как устроен.
