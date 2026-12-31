# Политики доступа (RLS)

Модель доступа к данным в Postgres/Supabase. Схема таблиц — [`schema.md`](schema.md),
решение об этой модели и его цена — [`ADR-004-portal-auth.md`](../architecture/decisions/ADR-004-portal-auth.md).
Правила ролей на языке бизнеса — [`../requirements/access-control.md`](../requirements/access-control.md).

## Действующая модель

На 16 декабря 2026 RLS включён на 37 таблицах `public`, в `pg_policies`
83 политики. Общий путь чтения проверяет `portal_can_view_section`,
изменения — `portal_can_edit_section`. Источник прав — действующее правило
роли с `project is null` в `portal_section_permissions`. Фильтр проектов
пользователя проверяется отдельно. Исключения перечислены в таблице ниже.

`portal_has_project` допускает активного `head`, сотрудника с `all_projects`
или с точным совпадением проекта в списке. `admin` сам по себе всех проектов
не даёт. У ставки проект проверяется через `rate_cards`, у ответа ОКК —
через родительскую проверку. Смена роли, деактивация или изменение списка
проектов учитываются при следующем запросе независимо от срока JWT.
История решения — [H-6](../ROLLOUT-project-access.md).

### Видимость адресов

Для SELECT из `addresses` после проверки `addresses` и проекта применяется
`portal_can_view_address(id)`. Для `address_demand_history` нужны `demand`,
проект и та же проверка по `address_id`. Она влияет и на итог
`staffing_demand_effective`, выполняемой с правами вызывающего.

1. Несуществующий адрес скрыт. `head` и `admin` проходят дополнительную
   проверку видимости существующего адреса. Проверки раздела и проекта остаются.
2. Для остальных учитываются правила групп сотрудника в том же проекте и
   городе. Правило точного адреса приоритетнее городского. Внутри уровня
   выбирается последнее по `created_at`. Результат задаёт `visible`.
3. Если правила своих групп нет, адрес доступен только при отсутствии
   правил любой группы для этого адреса и города в соответствующем проекте.

Панель в «Потребности» показывается роли `admin`. Для самих таблиц
`visibility_*` применяется `portal_require_admin()`, допускающая активные
роли `admin` и `head`. У `project_demand_updates` политика чтения проверяет
проект. Список отметок не является историей по дням.

## Фаза C: политики переведены на VIEW/EDIT

11 августа 2026, миграции `20260811110000`…`20260811110300`, **применены к
боевой базе 11 августа 2026**. Все 50 политик переписаны: `select` спрашивает
`portal_can_view_section(<раздел>)`, `insert`/`update`/`delete` —
`portal_can_edit_section(<раздел>)`. Проектная проверка H-6 перенесена
дословно, принцип не менялся.

**Единственное изменение поведения — `project_import_configs` и
`staffing_demand_imports` получили `portal_has_project(project)`** (миграция
C4, `20260811110300`). Пробел, зафиксированный ниже как долг, закрыт:
координатор с ограниченным списком проектов больше не видит конфигурацию
парсера и историю импортов чужих проектов. `head` не затронут (bypass).

Остальные три миграции (C1–C3) поведение не меняют — у затронутых разделов
в baseline `can_edit = can_view`, а у `vacancies` разница уже закодирована
в матрице.

**Чтение `candidate_list_options` не привязано к разделу** — с
26 августа 2026 его открывает любой активный сотрудник портала
(`portal_is_active_user()`), см. миграцию `20260826100000`. До этого
требовался VIEW раздела «Кандидаты», и роль без него — например «ОКК» с
одним лишь «Контролем качества» — получала **ноль строк вместо отказа**:
все выпадающие списки формы молча оказывались пустыми. Таблица носит
историческое имя, но с TASK-009 это общепортальный справочник, который
читают шесть разделов, поэтому условие чтения не может зависеть от одного
из них. Запись осталась под `portal_can_edit_section('settings')`.

**Связка «раздел + `settings`»** применяется при записи
`address_demand_history`, `project_import_configs` и `staffing_demand_imports`.
Для двух последних также нужны оба просмотра при чтении.

У `vacancy_*` та же связка, наоборот, **растворена** в
`portal_can_edit_section('vacancies')` — там различие уже несёт baseline
(`can_edit = false` у manager/recruiter).

Вместе с политиками обновлены три `SECURITY DEFINER`-функции
(`portal_save_vacancy_project_tree`, `portal_duplicate_vacancy_project`,
`search_vacancy_projects`): они обходят RLS, поэтому проверка внутри тела —
основной гейт записи для редактора вакансий, и оставить её на старом
`portal_can` значило бы завести второй, расходящийся гейт.

## Фаза A в истории перехода

11 августа 2026 добавлены четыре миграции (`20260811100000`…`20260811100300`,
**применены к боевой базе 11 августа 2026**), переносящие матрицу прав из кода в таблицу
`portal_section_permissions` и вводящие разделение `visible`/`can_view`/
`can_edit` — см. [`ADR-005`](../architecture/decisions/ADR-005-access-control-v2.md).

В фазе A сами политики ещё не менялись. Изменилась реализация функций.

- `portal_can(section)` стал синонимом `portal_can_view_section(section)`;
- `portal_role_sections(role)` читает `portal_section_permissions` вместо
  захардкоженного `case`.

Baseline матрицы воспроизводит прежние права один в один (сверка —
`src/lib/auth/sectionPermissionsSeed.test.ts`, 23 теста), поэтому наблюдаемое
поведение для всех четырёх ролей не меняется. Перевод политик на явные
`portal_can_view_section`/`portal_can_edit_section` завершён в фазе C.

**Ловушка фазы C, зафиксированная заранее** (учтена при реализации, см.
раздел «Фаза C» выше). У пяти таблиц запись гейтится *вторым* разделом, а не
своим собственным. Переводить их на `can_edit` «своего» раздела нельзя —
роли получат права, которых у них сейчас нет:

| Таблица | До фазы C | После фазы C |
|---|---|---|
| `candidate_list_options` | `portal_can('settings')` | `portal_can_edit_section('settings')` |
| `vacancy_*` (5 таблиц) | `vacancies` + `settings` | `portal_can_edit_section('vacancies')` — в baseline уже `false` у manager/recruiter |
| `address_demand_history` | `addresses` + `settings` | `... and portal_can_edit_section('settings')` |
| `project_import_configs` | `addresses` + `settings` | `... and portal_can_edit_section('settings')` |
| `staffing_demand_imports` | `addresses` + `settings` | `... and portal_can_edit_section('settings')` |

В исходной матрице «Адреса» редактировали все четыре роли, а импорт и историю —
только head/coordinator. Гранулярность «роль × раздел» это одним булевым
полем не выражает, поэтому связка «раздел + `settings`» сохраняется.

## Состав политик по таблицам

Наличие политики обозначено ✅. Действие требует также соответствующего
GRANT, выполнения условий USING и WITH CHECK. Таблица не описывает
эффективные привилегии роли или вызовы через SECURITY DEFINER.
Проверка грантов по SEC-3 остаётся обязательной.

| Таблица | Раздел и дополнительные условия | select | insert | update | delete |
|---|---|:--:|:--:|:--:|:--:|
| `candidates` | `candidates`, проект | ✅ | ✅ | ✅ | ❌ |
| `candidate_list_options` | активный сотрудник / запись `settings` | ✅ | ✅ | ✅ | ❌ |
| `staffing_demand` | `demand`, проект | ✅ | ✅ | ✅ | ✅ |
| `staffing_demand_rows` | `demand`, проект | ✅ | ✅ | ✅ | ❌ |
| `staffing_demand_history` | `demand`, проект | ✅ | ❌ | ❌ | ❌ |
| `portal_users` | — | ❌ | ❌ | ❌ | ❌ |
| `portal_sessions` | — | ❌ | ❌ | ❌ | ❌ |
| `portal_audit_log` | — | ❌ | ❌ | ❌ | ❌ |
| `addresses` | `addresses`, проект | ✅ | ✅ | ✅ | ❌ |
| `rate_cards` | `rates`, проект | ✅ | ✅ | ✅ | ✅ |
| `rates` | `rates`, проект блока | ✅ | ✅ | ✅ | ✅ |
| `portal_login_attempts` | — | ❌ | ❌ | ❌ | ❌ |
| `vacancy_projects` | `vacancies` | ✅ | ✅ | ✅ | ❌ |
| `vacancy_sections` | `vacancies` | ✅ | ✅ | ✅ | ✅ |
| `vacancy_fields` | `vacancies` | ✅ | ✅ | ✅ | ✅ |
| `vacancy_attachments` | `vacancies` | ✅ | ✅ | ✅ | ✅ |
| `vacancy_history` | `vacancies` | ✅ | ❌ | ❌ | ❌ |
| `project_import_configs` | `addresses` + `settings`, проект | ✅ | ✅ | ✅ | ✅ |
| `staffing_demand_imports` | `addresses` + `settings`, проект | ✅ | ✅ | ✅ | ❌ |
| `address_demand_history` | `demand` / запись `addresses` + `settings`, проект | ✅ | ✅ | ✅ | ✅ |
| `portal_section_permissions` | — | ❌ | ❌ | ❌ | ❌ |
| `quality_checklists` | `quality` | ✅ | ✅ | ✅ | ❌ |
| `quality_checklist_groups` | `quality` | ✅ | ✅ | ✅ | ✅ |
| `quality_checklist_items` | `quality` | ✅ | ✅ | ✅ | ✅ |
| `quality_reviews` | `quality`, проект | ✅ | ❌ | ❌ | ❌ |
| `quality_review_scores` | `quality`, проект | ✅ | ❌ | ❌ | ❌ |
| `knowledge_materials` | `knowledge` | ✅ | ✅ | ✅ | ❌ |
| `staff_directory` | `staff` | ✅ | ✅ | ✅ | ❌ |
| `staff_schedule_months` | `staff` | ✅ | ✅ | ✅ | ❌ |
| `quality_employees` | — | ❌ | ❌ | ❌ | ❌ |
| `project_contracts` | `contracts`, проект | ✅ | ✅ | ❌ | ✅ |
| `demand_map_reports` | `demand`, проект | ✅ | ❌ | ❌ | ❌ |
| `visibility_groups` | `portal_require_admin()` | ✅ | ✅ | ✅ | ✅ |
| `visibility_group_members` | `portal_require_admin()` | ✅ | ✅ | ✅ | ✅ |
| `visibility_rules` | `portal_require_admin()` | ✅ | ✅ | ✅ | ✅ |
| `project_demand_updates` | проект | ✅ | ❌ | ❌ | ❌ |
| `marketing_workbook_rows` | `marketing` | ✅ | ❌ | ❌ | ❌ |

- В `staffing_demand` очистка удаляет ручную строку. Историю пишут триггеры.
  У кандидатов, адресов и справочников используется архив или деактивация.
  У ставок и договоров удаление физическое.
- DELETE снимков нужен при отмене импорта. Прямой DELETE адресов не
  предусмотрен. [Отмена](../requirements/addresses.md#известные-ограничения-импорта)
  состоит из нескольких запросов.
- В `project_contracts` INSERT требует активный проект из справочника и
  `created_by = portal_current_user_id()`. UPDATE не предусмотрен.
- У вакансии разрешена архивация, у её полей, разделов и вложений —
  физическое удаление. История сохраняется. Запись дерева через RPC требует
  редактирования `vacancies`. Название проекта не ограничивает чтение
  справочника вакансий, базы знаний, маркетинга или графика.

- **`quality_reviews`/`quality_review_scores` — только чтение** (TASK-013).
  Отсутствие INSERT/UPDATE-политик здесь не забывчивость, а решение:
  путь сохранения баллов — `portal_save_quality_review`
  (`SECURITY DEFINER`), которая пересчитывает проценты из проставленных
  баллов. Разреши прямую запись — и `total_score` стал бы полем, куда клиент
  присылает любое число независимо от баллов (ADR-006). Гранты на запись
  этим двум таблицам не выданы, так что дверь закрыта и на уровне привилегий
  Postgres, а не только политик. Так стало **не сразу**: при создании таблиц
  legacy-триггер платформы выдал обеим ролям полный набор прав, включая
  TRUNCATE (который RLS не проверяет вовсе) — устранено миграцией
  20260818100800, см. docs/database/migrations.md. Шаблоны (`quality_checklist*`), наоборот,
  имеют политики записи. Редактор вызывает `portal_save_quality_checklist_tree`.
  Архивация проверки выполняется через `portal_archive_quality_review`. У самих
  шаблонов нет delete (архивируются), у блоков и пунктов есть — пока на них
  не сослалась ни одна проверка, дальше останавливает `on delete restrict`.
- У пяти таблиц `portal_*` в матрице и у `quality_employees` прямых
  политик нет. Проверки полномочий внутри административных RPC обязательны.

## Функции доступа

Далее указано назначение функций и предполагаемый контекст вызова.
Это не инвентаризация EXECUTE. Для аудита проверяют фактические права,
включая наследование и PUBLIC, и условия внутри функций.

| Функция | Контекст вызова | Назначение |
|---|---|---|
| `portal_can(section)` | anon, authenticated | Есть ли у запроса доступ к разделу. Используется в политиках. С `20260811100200` — синоним `portal_can_view_section` |
| `portal_can_view_section(section)` | anon, authenticated | Фаза A: может ли открыть раздел и читать данные. Для `select`-политик. |
| `portal_can_edit_section(section)` | anon, authenticated | Фаза A: может ли изменять данные раздела. Для `insert`/`update`/`delete`. Проверять `can_view` отдельно не нужно — гарантировано `check`-инвариантом. |
| `portal_section_order()` | anon, authenticated | Фаза A: канонический список прав в порядке меню (14 разделов + `users`). Задаёт допустимые значения `section` и порядок в `portal_role_sections()` |
| `portal_has_project(project)` | anon, authenticated | H-6: есть ли доступ к проекту. `head` — всегда `true` (bypass), `all_projects = true` — тоже; остальные — `project = any(portal_users.projects)` |
| `portal_has_rate_card_project(rate_card_id)` | anon, authenticated | H-6: то же самое для `rates` — своей колонки `project` нет, ищет её через `rate_cards` |
| `portal_role_sections(role)` | anon, authenticated | Матрица «роль → разделы» в порядке меню. С `20260811100200` читает `portal_section_permissions`; сигнатура и результат прежние, но функция стала `stable` + `security definer` (см. ADR-005) |
| `portal_role_permissions(role)` | anon, authenticated | Фаза D: матрица роли как объект `{раздел: {visible, can_view, can_edit}}` — то, что уезжает клиенту внутри `portal_user_json`. Только UX, доступ решают политики |
| `portal_admin_list_section_permissions()` | authenticated | Фаза D: вся матрица для «Настройки → Доступы». Внутри — `portal_require_admin()` |
| `portal_admin_set_section_permission(role, section, visible, can_view, can_edit)` | authenticated | Фаза D: правка одной ячейки + запись «было → стало» в журнал. Через `portal_require_admin()`. У `head` разделы `settings`/`users` отключить нельзя |
| `portal_admin_set_user_projects(user_id, projects, all_projects)` | authenticated | Фаза D: проекты пользователя и признак «все проекты» + журнал. Через `portal_require_admin()` |
| `portal_save_vacancy_project_tree(project_id, expected_version, payload)` | authenticated | TASK-010: атомарное сохранение дерева вакансии (проект+разделы+поля+вложения), проверяет редактирование `vacancies` и `version` (оптимистическая блокировка) сама |
| `portal_duplicate_vacancy_project(project_id)` | authenticated | TASK-010: копирует вакансию целиком под новым id, та же проверка доступа |
| `search_vacancy_projects(query)` | authenticated | TASK-010: substring-поиск id вакансий по названию/разделам/полям; пусто, если нет `vacancies` |
| `staffing_demand_effective(p_from, p_to)` | authenticated | 20260807100300: читает `staffing_demand`+`address_demand_history` за диапазон дат. Обычная `language sql` функция без `SECURITY DEFINER` — выполняется с правами вызывающего, RLS обеих таблиц применяется как при прямом `SELECT`, отдельных прав не требует |
| `portal_current_user_id()` / `portal_current_session_id()` | anon, authenticated | Claim'ы `sub` / `sid` текущего JWT |
| `portal_login`, `portal_session_context`, `portal_logout` | portal_auth_caller, authenticated | Вход, проверка сессии, выход |
| `portal_admin_*` | authenticated | Управление пользователями и журнал. Внутри — `portal_require_admin()` |
| `portal_require_admin`, `portal_user_json`, `portal_assert_password` | — | Внутренние помощники |
| `portal_bootstrap_admin` | — | Первый администратор, только владельцем из SQL-редактора |

## Ключи и аутентификация

- В приложении используется **только publishable-ключ**. `service_role` в
  коде отсутствует.
- Supabase Auth не используется. Пароли лежат в `portal_users.password_hash`
  (bcrypt через `pgcrypto`), сессии — в `portal_sessions` (в базе только
  sha256 от токена).
- Токен доступа к данным портал подписывает ключом ES256
  (`SUPABASE_JWT_PRIVATE_JWK`), с `role: authenticated` и `sub` = id пользователя
  портала. Поэтому `auth.uid()` продолжает работать, и `changed_by` в истории
  «Потребности» по-прежнему проставляет база, а не клиент.

> Примечание: комментарий в самой первой миграции (`20260721133910`) упоминает
> `service_role` как временную модель до появления auth. Он **устарел**.
> Комментарии в миграциях `20260721202609` и `20260724100100` про
> «любой авторизованный сотрудник» тоже описывают прежнюю модель — политики
> из них удалены миграцией `20260728120000`.

## Ограничения текущей модели

Осознанный долг, зафиксированный явно:

1. ~~Нет разграничения по проектам~~ — **закрыто H-6** (3 августа 2026).
   Остаток долга: разграничение сейчас на уровне строк (какие проекты видны),
   не на уровне колонок (см. пункт 2 ниже) — увидев кандидата своего проекта,
   сотрудник видит все его поля, включая PII.
2. Персональные данные кандидата видны целиком сотруднику с правом
   просмотра и доступом к проекту. Ограничения на уровне колонок остаются
   отдельной задачей для соблюдения требований к персональным данным.
3. Клиент получает права из БД. Резервный список в `roles.ts` и начальное
   заполнение сверяют тесты. Они не проверяют настройки конкретного проекта.
4. Вход ограничен по IP. Три auth-RPC вызываются сервером с отдельным JWT.
5. [Тесты RLS](../../src/testing/rls/README.md) работают в изолированной
   среде по миграциям Git. Изменения, существующие только в подключённой
   базе, таким прогоном не воспроизводятся.

## Как проверить политики в боевой базе

```bash
npx supabase db query --linked "select tablename, policyname, cmd, roles::text, qual::text from pg_policies where schemaname='public' order by tablename, cmd"
```

Проверить гранты на функции:

```bash
npx supabase db query --linked "select p.proname, array_agg(a.rolname) from pg_proc p join pg_namespace n on n.oid=p.pronamespace left join aclexplode(p.proacl) x on true left join pg_roles a on a.oid=x.grantee where n.nspname='public' and p.proname like 'portal%' group by p.proname order by p.proname"
```

Оба запроса read-only и безопасны для прода.

Первый запрос показывает политики, второй — явные ACL функций. Чтобы
проверить фактическое право выполнения с учётом PUBLIC и наследования,
используют `has_function_privilege`. Для таблиц применяется
[`verify-grants.sql`](../../scripts/verify-grants.sql) по
[регламенту SEC-3](migrations.md).

## Обучение

На training_courses, training_progress и training_departments включён RLS.
Роли anon и authenticated не имеют прямых прав на таблицы. Для authenticated
доступен только вызов portal_training с проверкой роли и матрицы разделов.
Служебная роль service_role получает SELECT, INSERT, UPDATE и DELETE
по модели SEC-3. Реестр прав проверяется через scripts/verify-grants.sql.
