# Миграции

## Обучение пользователей

Миграция 20261231174104_portal_training.sql применена 31 декабря 2026 года. Добавлены три таблицы, RPC и 16 сценариев. Тип вызова portal_training в client.ts совпадает со сгенерированным контрактом. Полная замена database.types.ts отложена из-за несовместимости ранее изменённых типов в других разделах.

Миграция 20261231174652_portal_training_service_grants.sql явно задаёт служебные права для чистой установки (SEC-3).

## Восстановление файлов TASK-015

Из журнала Supabase восстановлены определения схемы для 11 ранее
отсутствовавших версий `20261214145323`–`20261216124519`. Версии
сохранены. Одноразовая рабочая корректировка архива Лавки, назначения
конкретных пользователей и содержимое графика в Git не переносились.
На чистой базе архивные таблицы пусты, роли и схема создаются миграциями.
Гранты для восстановленных объектов описаны явно и сверяются
`scripts/verify-grants.sql`. 17 ранее переименованных версий остаются
в журнале под исходными номерами. При сверке рабочей БД пользуйтесь
таблицей соответствия ниже: исторические миграции повторно не применяются.

`20261220213154_task_015_data_integrity.sql` обновляет уникальный ключ
ручной потребности, заменяет каскад удаления снимков ограничением
`ON DELETE RESTRICT` и добавляет транзакционную отмену импорта.
На 20 декабря 2026 года проверка рабочего каталога данных показала 0
дублирующихся ключей с пустым адресом. Повторите агрегатную проверку до
применения миграции. Сначала применяют новую миграцию к целевой базе,
затем выпускают приложение с вызовом нового RPC.

`supabase/migrations/*.sql` — **единственный источник истины** для схемы базы.
Структура таблиц описана в [`schema.md`](schema.md), политики доступа —
в [`policies.md`](policies.md).

## Правила

1. Любое изменение схемы — **новая** миграция. Уже применённые миграции
   не редактируются никогда, даже ради опечатки в комментарии.
2. После применения — **регенерация типов**:
   `npx supabase gen types typescript --linked > src/lib/supabase/database.types.ts`.
3. `database.types.ts` — генерируемый файл, вручную не правится.
4. Названия полей и enum не меняются без отдельного согласования и миграции.
5. Названия проектов и стадий заданы бизнесом дословно — не переименовываются.
6. Миграции пишутся **аддитивными и идемпотентными** там, где это возможно
   (`if not exists`, `on conflict do nothing`).
7. Миграция применяется к боевой базе **только по прямой команде** — у проекта
   один Supabase-контур, отдельного dev-стенда нет.
8. **Номер версии проверять на занятость до создания файла.** Учёт ведётся
   по числовому префиксу, и он же первичный ключ в
   `supabase_migrations.schema_migrations`. Две миграции с одним номером —
   не косметика: на чистой базе применение падает на дубле ключа (и это
   роняет джобу `rls-tests` целиком, ещё до тестов), а на уже применённой
   базе вторая запись молча теряется в `on conflict do nothing`, после чего
   журнал миграций врёт.

   Поймано 21 августа 2026: две параллельные работы взяли
   `20260821110000` — роли ОКК/Маркетолог и возврат общего чек-листа. CI
   лёг, в журнале осталась одна запись из двух, вторая миграция числилась
   непримененной, хотя её SQL на бою уже отработал. Лечение: переименовать
   более позднюю на свободный номер и дописать запись в журнал вручную.

   Проверка стоит одну команду: `ls supabase/migrations/ | tail -5`.
9. **Новая таблица = RLS + политики + явный `GRANT`.** Три части, не две.
   До SEC-3 (`20260813110000`) права выдавала платформа сама, и схема молча
   на это опиралась; теперь автовыдача отключена и в CI, и в модели прав.
   Забытый грант выглядит как работающая защита: PostgREST отвечает
   `403`/`42501` — тем же кодом, что и при отказе RLS. Ловит это
   `scripts/verify-grants.sql`, который CI выполняет до тестов; новая
   таблица данных без строки в его списке роняет проверку намеренно.

   Ориентир по составу: выдавать ровно то, что разрешают политики таблицы
   (`select`-политика → `grant select`, и так далее). `TRUNCATE`,
   `REFERENCES`, `TRIGGER`, `MAINTAIN` не выдаются никому; `anon` не
   получает ничего — политик для него нет ни на одной таблице.

   **Начинать с `REVOKE`, а не с `GRANT`.** Проверено на бою 19 августа
   2026 (TASK-013): legacy-триггер платформы `auto_expose_new_tables` на
   боевом проекте **всё ещё включён** и выдаёт `anon`/`authenticated`
   полный набор прав при каждом `CREATE TABLE`. Явные гранты его не
   отменяют — `GRANT` только добавляет. Отдельно опасен `TRUNCATE`: он
   табличный, и **RLS его не проверяет**, то есть забытый отзыв оставляет
   роли публикуемого ключа право стереть таблицу целиком. Образец —
   `20260818100800_quality_revoke_auto_grants.sql`.

   Проверять фактическое состояние после применения обязательно:
   `npx supabase db query --linked -f scripts/verify-grants.sql` (только
   чтение каталогов, безопасно для прода). Новая таблица требует и строки
   в `v_expected` этого скрипта — иначе проверка №5 упадёт намеренно.

## Порядок применения

> **Состояние на 16 декабря 2026.** До применения сверьте
> [расхождения журнала](#сверка-журнала-16-декабря-2026).
> Для подключённой базы штатную команду записи ниже нельзя считать
> готовым планом обновления. Совпадающее имя с другой версией может привести
> к повторной попытке создания существующего объекта. Сама сверка не
> требует `push`, `repair` или изменения истории.

```bash
npx supabase migration list --linked   # что применено, что нет
npx supabase db push --linked          # применить недостающие
```

Каждый файл выполняется **в одной транзакции**. Отсюда важное практическое
следствие: **нельзя добавить значение enum и тут же его использовать в том же
файле** — Postgres запрещает применять новое значение enum в транзакции,
которая его создала. Такие изменения разбиваются на две миграции (пример —
`20260725100000` + `20260725100100`).

## Проверка после применения

```bash
# состояние колонок
npx supabase db query --linked "select table_name, column_name, is_nullable from information_schema.columns where table_schema='public' and table_name='<таблица>'"

# ограничения
npx supabase db query --linked "select conname, pg_get_constraintdef(oid) from pg_constraint where conrelid='<таблица>'::regclass"
```

Проверять backfill фактическими данными, а не только структурой: `NOT NULL`
без корректного backfill упадёт на применении, а некорректный backfill
применится молча.

## Список миграций

### Сверка журнала 16 декабря 2026

В [каталоге Git](../../supabase/migrations/) на `dcca0f4` 121 SQL-файл.
В журнале подключённой БД 132 версии. Совпали по номеру 104, для 17
оставшихся файлов найдены одноимённые записи под другими номерами.
Ещё 11 записей журнала не имеют файла с таким номером или именем.
Сверены номера, имена и метаданные объектов. Совпадение текста SQL и
результаты переноса данных этим не проверяются.

**Декабрьские файлы.** Имя файла складывается из версии в Git, подчёркивания,
названия и расширения `.sql`. Для более ранних файлов версии совпадают.

| Название | Версия в Git | Версия в журнале БД |
|---|---|---|
| `rate_monthly_shifts` | `20261208133000` | `20261208132355` |
| `rate_monthly_bonus` | `20261208143000` | `20261208133520` |
| `rate_weekly_shifts` | `20261208153000` | `20261208134205` |
| `knowledge_base` | `20261208170000` | `20261208145428` |
| `knowledge_service_grants` | `20261208170100` | `20261208145908` |
| `knowledge_script_project` | `20261208172000` | `20261208172057` |
| `staff_schedule` | `20261208174000` | `20261208175458` |
| `staff_leadership` | `20261208174500` | `20261208181046` |
| `knowledge_catalog` | `20261209091000` | `20261209064030` |
| `quality_departments` | `20261209135000` | `20261209141722` |
| `manager_source_templates` | `20261209141000` | `20261209142902` |
| `manager_source_snapshot_length` | `20261209141100` | `20261209142939` |
| `manager_history_preserve_notes` | `20261209142000` | `20261209143743` |
| `quality_source_template_editor` | `20261210130000` | `20261210105955` |
| `coordinator_source_templates` | `20261210130100` | `20261210110006` |
| `quality_employee_registry` | `20261211010000` | `20261211010000` |
| `project_contracts` | `20261211180000` | `20261211192517` |
| `project_contracts_delete` | `20261211200000` | `20261211195654` |
| `demand_map_reports` | `20261214091537` | `20261214091537` |
| `demand_map_reports_service_role` | `20261214092031` | `20261214092031` |
| `lavka_daily_observations` | `20261214095335` | `20261214095335` |
| `portal_address_read_snapshot` | `20261214205011` | `20261214205011` |

**Только в журнале БД.** В числе затронутых объектов — операционный график,
роли, правила видимости, время изменения потребности и отчёт маркетинга.

| Версия | Название |
|---|---|
| `20261214145323` | `archive_verified_lavka_hot_exports_december_2026` |
| `20261214190946` | `staff_operations_monthly_roster` |
| `20261214192626` | `add_admin_and_operations_role_values` |
| `20261214192651` | `seed_admin_and_operations_role_permissions` |
| `20261214193308` | `allow_admin_role_in_user_management` |
| `20261214194628` | `create_visibility_matrix_tables` |
| `20261214194726` | `enforce_address_visibility_matrix` |
| `20261214195317` | `secure_visibility_matrix_admin_policies` |
| `20261214200836` | `save_matrix_scopes` |
| `20261215132928` | `track_project_demand_updates` |
| `20261216124519` | `marketing_workbook_rows` |

Чистая установка из Git не воспроизводит все объекты рабочей схемы.
Сопоставление имён не даёт оснований менять номера, повторять изменения
данных или помечать версии применёнными. Порядок работ с миграциями и
регламент SEC-3 выше сохраняются. См. также [таблицы](schema.md) и
[политики](policies.md).

### Предыдущие миграции

| Файл | Что делает |
|---|---|
| `20260721133910_create_candidates_table.sql` | Таблица `candidates`, enum `candidate_project` / `candidate_stage`, индексы, триггер `updated_at`, расширение `pg_trgm` |
| `20260721202609_candidates_rls_policies.sql` | RLS-политики `candidates` для `authenticated` |
| `20260722213735_candidate_list_options.sql` | Справочники подсказок: таблица + enum `candidate_list_type` |
| `20260722214949_candidate_list_options_order_active.sql` | `sort_order` и `is_active`, удаление delete-политики |
| `20260724100000_create_staffing_demand.sql` | Таблица `staffing_demand` (потребность по дате), unique `(project, city, demand_date)` |
| `20260724100100_staffing_demand_rls_policies.sql` | RLS-политики `staffing_demand`, включая **delete** |
| `20260724120000_create_staffing_demand_rows.sql` | `staffing_demand_rows` — статус и комментарий строки |
| `20260724130000_create_staffing_demand_history.sql` | `staffing_demand_history` + два `SECURITY DEFINER`-триггера аудита |
| `20260725100000_add_position_list_type.sql` | Значение `position` в enum `candidate_list_type` |
| `20260725100100_seed_positions_and_candidate_position.sql` | Засев 21 должности + колонка `candidates.position` |
| `20260727090000_add_position_to_staffing_demand.sql` | `position` в потребность, unique → `(project, city, position, demand_date)` |
| `20260727090100_add_position_to_staffing_demand_rows.sql` | `position` в метаданные строки, unique → `(project, city, position)` |
| `20260727090200_add_position_to_staffing_demand_history.sql` | `position` в аудит + пересборка обеих триггерных функций |
| `20260728120000_portal_auth.sql` | Встроенная авторизация: `portal_users` / `portal_sessions` / `portal_audit_log`, enum `portal_user_role` и `portal_audit_action`, функции `portal_*`, переезд всех политик данных на `portal_can(<раздел>)` |
| `20260729130000_create_addresses.sql` | Таблица `addresses` (раздел «Адреса»), text+CHECK вместо enum для `object_type`/`status`/`schedule_type`/`shift_type`/`payment_type`, индексы, триггер `set_addresses_audit_fields()` (`created_by`/`updated_by` + снимок логина) |
| `20260729130100_addresses_rls_policies.sql` | RLS-политики `addresses` (`select`/`insert`/`update` на `portal_can('addresses')`, без `delete` — soft-delete как у `candidates`) |
| `20260729130200_update_portal_role_sections_addresses.sql` | Добавляет `'addresses'` во все четыре роли в `portal_role_sections()` — раздел видят все, в отличие от большинства |
| `20260731100000_rates_list_types.sql` | Значения `project`/`legal_entity` в enum `candidate_list_type` (раздельно от следующей миграции — новое значение enum нельзя использовать в той же транзакции) |
| `20260731100100_create_rates.sql` | Таблицы `rate_cards` (блок условий) и `rates` (строка тарифа, FK `rate_card_id ... on delete cascade`), text+CHECK для `unit`/`schedule`/`office_status`, индексы, общий триггер `set_rates_audit_fields()`, засев 25 проектов и 11 юр. лиц в `candidate_list_options` |
| `20260731100200_rates_rls_policies.sql` | RLS-политики `rate_cards`/`rates` (`select`/`insert`/`update`/**`delete`** на `portal_can('rates')` — настоящий `delete`, как у `staffing_demand`, не soft-delete) |
| `20260731100300_update_portal_role_sections_rates.sql` | Добавляет `'rates'` во все четыре роли в `portal_role_sections()` — раздел видят все, как «Адреса» |
| `20260731120000_unify_project_free_text.sql` | `candidates.project` / `staffing_demand.project` / `addresses.project`: `alter column ... type text` (были enum `candidate_project`) — сводит список проектов во всём портале к одному управляемому справочнику `candidate_list_options` (`list_type = project`), которым до этого пользовались только «Ставки». Enum не удалён, просто больше не используется как тип колонки |
| `20260801100000_login_rate_limit.sql` | Применена. Фаза 1 защиты входа (C-3/C-4): таблица `portal_login_attempts`, функция ретенции `portal_purge_login_attempts()`, роль `portal_auth_caller`, пересоздание `portal_login` с параметром `p_ip` — ограничение частоты по источнику вместо блокировки учётной записи. `anon`-гранты сохранены. См. раздел ниже |
| `20260802200000_login_rate_limit_revoke_anon.sql` | Применена 2 августа 2026. Фаза 3: `revoke execute ... from anon` на всех трёх auth-функциях. Верифицировано `curl`: прямой вызов от `anon` отвергается (`42501`) на всех трёх; вызов через приложение (`portal_auth_caller`) продолжает работать. **C-3/C-4 закрыты полностью** |
| `20260803120000_addresses_document_links_check.sql` | H-3: функция `addresses_document_links_valid()` + `CHECK`-ограничение на `addresses.document_links` — форма `[{id,title,url,type}]` и `url` только `http(s)`, второй уровень защиты от хранимой XSS поверх валидации в `AddressDrawer.tsx`. Read-only проверка перед применением подтвердила отсутствие нарушающих строк — backfill не потребовался |
| `20260803130000_project_access_functions.sql` | H-6, фаза A. Функции `portal_has_project(text)` и `portal_has_rate_card_project(uuid)` — аддитивные, никем не вызываются, поведение не меняется. `head` — bypass (см. определение функции), остальные роли — проверка `project = any(portal_users.projects)` |
| `20260803140000_project_scoped_rls_policies.sql` | H-6, фаза C. Переписаны 22 политики на 7 таблицах (`candidates`, `staffing_demand`, `staffing_demand_rows`, `staffing_demand_history`, `addresses`, `rate_cards`, `rates`) — к существующей проверке `portal_can(<раздел>)` добавлено `and portal_has_project(project)` (для `rates` — `portal_has_rate_card_project(rate_card_id)`, у неё нет своей колонки `project`). Read-only аудит фазы B и точные определения политик до миграции — `docs/ROLLOUT-project-access.md` |
| `20260803150000_fix_set_user_active_audit_cast.sql` | Не связано с H-6, найдено при его тестировании. `create or replace` на `portal_admin_set_user_active()` — добавлен явный `::portal_audit_action` на `CASE`-выражение в `INSERT` в `portal_audit_log`; без каста функция падала с `42804` на **любом** вызове (и включение, и отключение доступа), с момента создания. Переключатель «Активен» в «Команда и роли» был полностью нерабочим — обнаружено впервые только сейчас, потому что раньше в проекте не было второй учётной записи, чтобы его переключить |
| `20260805100000_create_vacancy_projects.sql` | TASK-010. Корень раздела «Описание вакансии» — таблица `vacancy_projects` (без `slug`: селектор — `id`), `category_option_id` — настоящий FK на `candidate_list_options` (не свободный текст, как `project`/`city`/`position` в остальных разделах), `version` для оптимистической блокировки, триггер `set_vacancy_projects_audit_fields()`, trigram-индекс по `title` |
| `20260805100100_create_vacancy_sections.sql` | Таблица `vacancy_sections` — полностью произвольные разделы (без `template`/enum), `is_system` — единственный функциональный флаг (раздел «Общая информация») |
| `20260805100200_create_vacancy_fields.sql` | Таблица `vacancy_fields` — пары `label`/`value`, `field_type` text+CHECK на 8 значений (`text`/`textarea`/`rich_text`/`link`/`number`/`date`/`checkbox`/`select` — `select` зарезервирован, редактор не построен) |
| `20260805100300_create_vacancy_attachments.sql` | Таблица `vacancy_attachments` — внешние ссылки, обязательная привязка к вакансии, необязательная — к разделу (`on delete set null`, вложение переживает удаление раздела) |
| `20260805100400_create_vacancy_history.sql` | Таблица `vacancy_history` (только `select` для `authenticated`) + 4 `SECURITY DEFINER`-триггера, пишущие `to_jsonb(old)`/`to_jsonb(new)` при любом изменении проекта/раздела/поля/вложения |
| `20260805100500_vacancy_projects_rls_policies.sql` | RLS для всех пяти таблиц — `select` на `portal_can('vacancies')` (все 4 роли), `insert`/`update`/`delete` — `... and portal_can('settings')` (только head/coordinator, тот же приём, что у `candidate_list_options`) |
| `20260805100600_vacancy_projects_rpc.sql` | `SECURITY DEFINER`-функции `portal_save_vacancy_project_tree` (атомарное сохранение дерева с проверкой `version`), `portal_duplicate_vacancy_project`, `search_vacancy_projects` (substring-поиск по всем вакансиям) + trigram-индексы на `vacancy_fields.label`/`value`, `vacancy_sections.title`. Правлена после первой попытки применения: `search_vacancy_projects` падала с `42P10` (`ORDER BY vp.title` при `SELECT DISTINCT vp.id` — title не входил в список distinct); исправлено через подзапрос. Все три функции — `create or replace`, не `create`, чтобы повторный запуск после частичного сбоя был безопасен |
| `20260805100700_add_vacancy_category_list_type.sql` | Значение `vacancy_category` в enum `candidate_list_type` (отдельно — та же причина, что у `20260725100000`) |
| `20260805100800_seed_vacancy_categories.sql` | Засев 7 категорий (те же, что были захардкожены в старом `vacancyData.ts`) в `candidate_list_options` |
| `20260805110000_add_demand_import_support.sql` | Импорт потребности из Excel (раздел «Адреса»). `staffing_demand`: `+address text NULL`, `+source text NOT NULL DEFAULT 'manual'`, `+import_id uuid` (FK на новую таблицу); unique-констрейнт расширен полем `address`. Новые таблицы `project_import_configs` (парсер+маппинг колонок на проект, засеяны 4 временных generic-конфига) и `staffing_demand_imports` (история с `error_log`/`warnings` в jsonb). RLS — `portal_can('addresses') and portal_can('settings')`, тот же приём, что у записи в раздел «Описание вакансии». **Колонки, добавленные тут в `staffing_demand`, импорт больше не использует** — см. `20260807100000` |
| `20260807100000_addresses_import_source.sql` | Импорт пишет в «Адреса», а не в «Потребность»: `addresses` `+source text NOT NULL DEFAULT 'manual'` (`check in ('manual','excel')`), `+import_id uuid` (FK на `staffing_demand_imports`), индекс по `import_id`. Уникального индекса по (project, city, full_address, position) намеренно нет — в таблице уже могут быть ручные дубликаты, сопоставление делается в приложении (`addressPlan.ts`) |
| `20260807100100_lavka_conditions_mapping.sql` | Только данные, без DDL: в `column_mapping` конфига `lavka_v1` добавлены колонки условий («Метро», «График», «Ночной формат работы», «Разгрузка»), `version` → 2. `parser_key` не меняется — структура файла та же, парсер просто начал читать столбцы, которые в нём и так были. jsonb-конкатенация (`||`) — идемпотентно и не затирает ручные правки конфига |
| `20260807100200_import_sync_mode.sql` | Режим «Синхронизировать»: CHECK на `staffing_demand_imports.mode` расширен до `('replace','add','sync')`, `+zeroed_rows integer NOT NULL DEFAULT 0`. Нужен, потому что выгрузка тикетов показывает только открытые позиции — закрытый объект из неё исчезает, и без обнуления карточка навсегда сохраняет старое `required_count` |
| `20260807100300_address_demand_history.sql` | Дата потребности + история по адресам. Новая таблица `address_demand_history` (снимок `required_count` по адресу и дате, `unique (address_id, demand_date)`, индекс `(demand_date, project, city, position)` — **ведущая `demand_date`**, не `project`, см. `schema.md`), RLS (`select` на `portal_can('demand')`, запись — на `portal_can('addresses') and portal_can('settings')`); `staffing_demand_imports` `+demand_date date NULL`; функция `staffing_demand_effective(p_from, p_to)` — `FULL OUTER JOIN` `staffing_demand`×агрегата `address_demand_history`, `language sql stable` (без `SECURITY DEFINER` — `SECURITY INVOKER` по умолчанию), обоснование выбора функции вместо `VIEW` и `FULL OUTER JOIN` вместо `LEFT JOIN`/`UNION ALL` — в `schema.md`. Не меняет схему `staffing_demand`/`addresses` |
| `20260808100000_add_stage_terminated.sql` | Значение `Уволился` в enum `candidate_stage` — отдельно (та же причина, что у `20260725100000`). Применена 8 августа 2026 (`supabase db query -f`, см. примечание ниже) |
| `20260808100100_add_termination_list_types.sql` | Значения `termination_reason`/`return_reason` в enum `candidate_list_type` — отдельно от следующей миграции (та же причина). Применена 8 августа 2026 |
| `20260808100200_add_candidate_termination_fields.sql` | `candidates` `+termination_reason text`, `+terminated_at timestamptz`, `+return_reason text`, индекс по `terminated_at`. Применена 8 августа 2026 |
| `20260808100300_seed_termination_return_reasons.sql` | Засев 12 причин увольнения и 9 причин возвращения в `candidate_list_options`, формулировки от бизнеса. Применена 8 августа 2026 |
| `20260811100000_portal_section_permissions.sql` | **Применена 11 августа 2026.** Новая модель доступа, фаза A (ADR-005). Функция `portal_section_order()` (канонический список прав + порядок меню), таблица `portal_section_permissions` (`role`/`section`/`project` nullable/`visible`/`can_view`/`can_edit`) с инвариантами `can_edit => can_view => visible`, два частичных unique-индекса (обычный не годится: `NULL` не конфликтует с `NULL`), RLS без политик + отзыв грантов, baseline seed на 44 строки. Аддитивная: ничего её пока не читает |
| `20260811100100_portal_users_all_projects.sql` | **Применена 11 августа 2026.** `portal_users` `+all_projects boolean not null default false` — доступ ко всем проектам, включая будущие, без перечисления руками. Все существующие учётки получают `false`, `projects` не трогается. На поведение не влияет до следующей миграции |
| `20260811100200_portal_section_permission_functions.sql` | **Применена 11 августа 2026.** `portal_can_view_section(text)` / `portal_can_edit_section(text)`; `portal_can(text)` → синоним VIEW; `portal_role_sections(role)` переписана на чтение таблицы. Сигнатура и результат последней прежние, но волатильность `immutable` → `stable` (читает таблицу) и добавлен `security definer` (иначе RLS вернула бы пустой массив). **Политики RLS не трогаются** |
| `20260811100300_portal_has_project_all_projects.sql` | **Применена 11 августа 2026.** `portal_has_project()` учитывает `all_projects`. Обе прежние ветки сохранены буква в букву: `head` — bypass как был, иначе `project = any(projects)`. Архитектура H-6 не меняется |

| `20260811110000_rls_view_edit_data_tables.sql` | **Применена 11 августа 2026.** Фаза C1: 22 политики на 7 проектных таблицах (`candidates`, `staffing_demand`, `_rows`, `_history`, `addresses`, `rate_cards`, `rates`) переведены на `portal_can_view_section` (select) / `portal_can_edit_section` (insert/update/delete). Проектная проверка H-6 перенесена дословно. Поведение не меняется |
| `20260811110100_rls_view_edit_settings_gated.sql` | **Применена 11 августа 2026.** Фаза C2: `candidate_list_options` (3) и `address_demand_history` (4). Административный гейт **сохранён** как `portal_can_edit_section('settings')` — перевод на `can_edit` своего раздела выдал бы manager/recruiter права, которых у них нет. Поведение не меняется |
| `20260811110200_rls_view_edit_vacancies.sql` | **Применена 11 августа 2026.** Фаза C3: 16 политик на пяти `vacancy_*` + три `SECURITY DEFINER`-функции (`portal_save_vacancy_project_tree`, `portal_duplicate_vacancy_project`, `search_vacancy_projects`). Связка `vacancies + settings` растворена в `portal_can_edit_section('vacancies')` — различие уже несёт baseline. Поведение не меняется |
| `20260811110300_rls_import_tables_project_scope.sql` | **Применена 11 августа 2026. Единственная миграция фазы C, меняющая поведение.** `project_import_configs` (`for all` разбита на insert/update/delete) и `staffing_demand_imports` получают `portal_has_project(project)` — закрытие пробела H-6. Координатор перестаёт видеть импорты чужих проектов; `head` не затронут |

| `20260813100000_audit_action_permissions.sql` | **Применена 13 августа 2026.** Фаза D: два значения enum `portal_audit_action` — `section_permission_changed`, `user_projects_changed`. Отдельной миграцией: новое значение enum нельзя использовать в транзакции, которая его создала |
| `20260813100100_permission_payload.sql` | **Применена 13 августа 2026.** Фаза D: ограничение `portal_users_projects_not_empty` ослаблено до `all_projects or cardinality(projects) > 0`; новая `portal_role_permissions(role)` — матрица роли как jsonb; `portal_user_json()` расширена полями `all_projects` и `permissions`, из-за чего их автоматически получают `portal_login` и `portal_session_context` — переписывать `portal_login` (там живёт лимит входа C-3/C-4) не потребовалось. `portal_admin_list_users()` пересоздана отдельно (`drop`+`create`, состав колонок у `returns table` не меняется через `create or replace`): она объявлена явным списком колонок и `portal_user_json` не использует |
| `20260813100200_permission_admin_rpc.sql` | **Применена 13 августа 2026.** Фаза D: `portal_admin_list_section_permissions()`, `portal_admin_set_section_permission(...)`, `portal_admin_set_user_projects(...)` — все под `portal_require_admin()` (роль head) и с записью «было → стало» в `portal_audit_log`. Плюс `portal_admin_update_user` согласована с «Все проекты»: пустой список проектов допустим, если у учётки поднят `all_projects` |

| `20260813110000_explicit_table_grants.sql` | **Применена 14 августа 2026.** SEC-3: явные табличные `GRANT`'ы вместо неявной автовыдачи платформы. Отзывает всё у `anon` и `authenticated` на всех таблицах и последовательностях `public` (циклом — чтобы не пропустить таблицу), затем выдаёт `authenticated` ровно то, что разрешают политики каждой таблицы, и подтверждает минимум для `service_role`. `anon` не получает ничего; `TRUNCATE`/`REFERENCES`/`TRIGGER`/`MAINTAIN` не выдаются. Заодно закрывает `portal_login_attempts_id_seq`, доступную `anon`/`authenticated` с `20260801100000`. Политики RLS и функции не трогаются |
| `20260818100000_quality_list_types.sql` | **Применена 19 августа 2026.** TASK-013: `qc_objection` и `qc_violation` в enum `candidate_list_type`. Отдельным файлом — новое значение enum нельзя использовать в создавшей его транзакции |
| `20260818100100_create_quality_checklists.sql` | **Применена 19 августа 2026.** Шаблоны: `quality_checklists`/`quality_checklist_groups`/`quality_checklist_items`, триггер аудита и `bump_quality_checklist_version` (правка состава поднимает версию шаблона). RLS включён, политик нет — они в `20260818100300` |
| `20260818100200_create_quality_reviews.sql` | **Применена 19 августа 2026.** Проверки: `quality_reviews` + `quality_review_scores`, семь индексов, триггер аудита. `total_score`/`group_scores` хранятся, а не выводятся — см. ADR-006 |
| `20260818100300_quality_rls_policies.sql` | **Применена 19 августа 2026.** Политики на `portal_can_view_section('quality')` / `portal_can_edit_section('quality')` + `portal_has_project(project)` у проверок. У `quality_reviews`/`quality_review_scores` **только SELECT**: запись идёт через RPC, гранты на запись не выдаются (правило SEC-3 соблюдено — гранты явные и поимённые) |
| `20260818100400_quality_rpc.sql` | **Применена 19 августа 2026.** `portal_save_quality_review(uuid, jsonb)` — атомарное сохранение с пересчётом процентов; `portal_quality_report(date, date, text, text)` — сводка по сотруднику и проекту. Обе `security definer`, право проверяют в теле |
| `20260818100500_quality_section_permissions.sql` | **Применена 19 августа 2026.** `'quality'` в `portal_section_order()` (после `rates`) и четыре строки в `portal_section_permissions`: head/coordinator — view+edit, manager — только view, recruiter — нет. `portal_role_sections()` не трогается: с `20260811100200` она читает таблицу |
| `20260818100600_seed_quality_checklists.sql` | **Применена 19 августа 2026.** Девять шаблонов из рабочих Excel: проверка самоотказа (4 критерия) и восемь чек-листов проектов (35–40 пунктов в 9 блоках). Сгенерирована из файлов программно; в конце возвращает `version = 1` — иначе триггер версии оставил бы свежим шаблонам номера вида 46 |
| `20260818100700_seed_quality_objections.sql` | **Применена 19 августа 2026.** 25 значений справочника `qc_objection`. `qc_violation` намеренно пуст: в исходных листах эта колонка заполнена бессистемно |
| `20260818100800_quality_revoke_auto_grants.sql` | **Применена 19 августа 2026.** Отзывает у `anon`/`authenticated` всё, что выдал legacy-триггер платформы при создании пяти таблиц, и заново выдаёт ровно разрешённое политиками. Заведена по факту находки при применении — см. ниже |
| `20260819100000_fix_samokat_local_checklist.sql` | **Применена 19 августа 2026.** Исправляет засев чек-листа «Самокат местные»: вместо текстов пунктов там оказались продублированы названия блоков (шапка этого листа устроена иначе, чем у остальных семи). Структура, шкалы и порядок не меняются — только заголовки; версия шаблона поднята на 1 |
| `20260819110000_quality_rpc_guards.sql` | **Применена 19 августа 2026.** Фаза A аудита: обновление проверяет доступ к проекту существующей строки (SEC-01, до этого проверялся только проект из payload); `kind` берётся из шаблона, а не из payload (SEC-02); завершить проверку с незаполненными пунктами нельзя (BUG-01). Схема, политики и гранты не трогаются |
| `20260819120000_seed_kc_employees.sql` | **Применена 19 августа 2026.** Фаза B4 аудита: 30 сотрудников КЦ в справочник `candidate_list_options` (`list_type = recruiter`) — список был пуст, поэтому выпадающий список в форме проверки оказался бы бесполезен. Имена собраны программно из обоих рабочих файлов и нормализованы |
| `20260820160000_quality_archive_action_cast.sql` | **Применена 20 августа 2026.** Исправление B1: действие журнала выбиралось через `CASE` из двух нетипизированных литералов, а такой `CASE` резолвится в `text` — вставка в enum-колонку падала, и архивация не работала ни у кого. Добавлено явное приведение. Поймал RLS-тест: проверка «функция существует» этого увидеть не могла, тело plpgsql типизируется при вызове |
| `20260820150000_quality_archive_actions.sql` | **Применена 20 августа 2026.** Фаза B1 аудита: события `quality_review_archived`/`quality_review_restored` в enum `portal_audit_action`. Отдельные значения, а не признак внутри «изменил»: строка журнала должна читаться сама по себе |
| `20260820150100_quality_review_archive.sql` | **Применена 20 августа 2026.** Фаза B1 (DATA-02): колонка `archived_at`, частичный индекс по активным, RPC `portal_archive_quality_review` (гейт can_edit + проект строки, пишет в журнал). **Обе отчётные функции получили `archived_at is null`** — в этом и смысл действия: архивная проверка не должна двигать средние |
| `20260826100000_list_options_portal_wide_read.sql` | Чтение `candidate_list_options` открыто любому активному сотруднику (`portal_is_active_user()`) вместо VIEW раздела «Кандидаты». Боевая жалоба: у роли «ОКК» пусты все списки формы проверки сразу — политика писалась 11 августа, когда таблица ещё была справочником кандидатов, а TASK-009 сделал её общепортальной. Точечное `or ... ('quality')` отвергнуто: чинит один случай из шести. Запись не менялась |
| `20260821150000_quality_objection_stats.sql` | **Применена 21 августа 2026.** `portal_quality_objection_stats` — возражения кандидатов: частота и средний итог проверок, где возражение встретилось. Единственный агрегат раздела, который говорит не о работе сотрудников, а о том, что говорят кандидаты: частота возражения зависит от условий вакансии и рынка, а не от качества прослушки. Пустое возражение не учитывается — «не заполнили» и «возражения не было» разные вещи |
| `20260821140000_quality_trend_and_distribution.sql` | **Применена 21 августа 2026.** Два агрегата под графики сводки: `portal_quality_report_by_month` (помесячная динамика, вид проверки не сворачивается — у прослушек и самоотказов разный смысл) и `portal_quality_score_distribution` (сколько проверок в каждом диапазоне итога; диапазоны возвращаются всегда все четыре, включая пустые — ноль честнее отсутствующего столбца). Оба повторяют правила остальных агрегатов: только завершённые, архивные исключены, право и проектная изоляция проверяются внутри запроса |
| `20260821130000_align_checklist_titles_to_source.sql` | **Применена 21 августа 2026.** 15 переименований пунктов в шаблонах «Бургер кинг Россия» и «Самокат Вахта» — формулировки приведены к рабочему файлу под импорт истории. Расхождения возникли оттого, что шаблоны копировали между проектами: у этих двух они оказались зеркальными. Меняется только текст пункта; шкала, вес, признаки и порядок не трогаются, выставленные оценки не затрагиваются (у прошлых проверок формулировка хранится снимком). Каждый UPDATE адресован по id и сверяет прежний текст — прежние формулировки видны в условии, правка отменяется чтением файла задом наперёд. На чистой базе CI не затрагивает ни строки: идентификаторы боевые |
| `20260821120000_restore_common_call_checklist.sql` | **Применена 21 августа 2026.** Возвращает общий чек-лист звонка. В редакторе у единственного общего шаблона сменили проект на «Газпромнефть» — и он не скопировался, а переехал: строка одна, у неё просто стало другое значение `project`. У остальных двадцати проектов не осталось никакого шаблона звонка. Состав копируется из архивного «Чек-лист звонка — Самокат» — того же источника, из которого общий собирали 19 августа; правки Газпромнефти (94 версии, критерии АЗС) не тронуты. Идемпотентна |
| `20260821100000_quality_group_title_deferrable.sql` | **Применена 21 августа 2026.** `quality_checklist_groups_title_key` стало откладываемым (`deferrable initially immediate`), и `portal_save_quality_checklist_tree` откладывает его внутри своей транзакции. Дерево сохраняется целиком: новые блоки вставляются раньше, чем удаляются исчезнувшие, и на полпути два блока законно носят одно название. Без отсрочки ломались обмен названиями двух блоков и замена блока одноимённым — оба с нечитаемым `duplicate key`. Перестановка порядка операций спасла бы только от второго случая. Нашла джоба `rls-tests` |
| `20260820200000_quality_checklist_conflict_code.sql` | **Применена 20 августа 2026.** Конфликт версии шаблона сигналится `P0001`, как у `portal_save_quality_review`, а не `40001`. `40001` — serialization_failure, класс «повтори транзакцию»: драйверы и пулеры повторяют такой запрос сами, хотя повторять нечего. В джобе `rls-tests` это дало тест, висевший до таймаута. Клиент ловит конфликт по тексту, не по коду |
| `20260820190000_quality_checklist_duplicate_guard.sql` | **Применена 20 августа 2026.** Понятный отказ вместо сырого `duplicate key` при попытке завести второй действующий шаблон на ту же пару «вид + проект». Частичные уникальные индексы стоят с `20260818100100`, но до редактора нарушить их было неоткуда — шаблоны заводились миграциями. Проверка стоит до вставки, а не отловом `unique_violation`: перехватывать исключение значило бы полагаться на то, что оно возникло именно по этой причине. `is not distinct from` — из-за NULL у общего шаблона. Поймал RLS-тест |
| `20260820180000_quality_checklist_tree_rpc.sql` | **Применена 20 августа 2026.** Фаза 4 TASK-013: `portal_save_quality_checklist_tree` — сохранение шаблона целиком одной транзакцией (шаблон + блоки + пункты, вставки/обновления/удаления вперемешку) с проверкой версии. Пропавшая из payload строка удаляется, только если на неё не ссылается ни одна проверка, иначе архивируется — решение принимается явной проверкой, а не отловом `on delete restrict`. Впервые у шаблонов появилась проектная изоляция: проверяется доступ и к записанному проекту, и к присланному, иначе чужой шаблон можно было бы «перенести» к себе (тот же класс дыры, что SEC-01 у проверок) |
| `20260820170000_quality_violation_zeroes.sql` | **Применена 20 августа 2026.** Обратная связь команды КЦ: справочник `qc_violation` засеян тремя значениями («Дезинформация», «Хамство», «Слив кандидата»); любое из них обнуляет итог звонка наравне с нулём по критическому пункту — проценты блоков при этом остаются настоящими; `allow_na` снят у переключателя «Было возражение?» и у всех пунктов «Прослушки самоотказов». Существующие ответы не затронуты: `is_na` на этих пунктах не было (проверено до применения). Правило обнуления живёт в двух местах, второе — `qualityScore.ts` |
| `20260820140000_quality_review_version.sql` | **Применена 20 августа 2026.** Фаза B3 аудита (BUG-05): колонка `version` у `quality_reviews` под оптимистическую блокировку |
| `20260820140100_quality_save_version_check.sql` | **Применена 20 августа 2026.** Вторая половина B3: у RPC появляется `p_expected_version`, несовпадение отвергается исключением `version_conflict` (текст взят у вакансий — клиент отличает конфликт именно по нему). Обновление **без** версии тоже отвергается: это и есть тихая перезапись. `drop`+`create` — меняется список аргументов, иначе рядом осталась бы старая перегрузка без проверки; гранты выданы заново |
| `20260820130000_quality_score_snapshot.sql` | **Применена 20 августа 2026.** Фаза B2 аудита (BUG-02): пять колонок-снимка в `quality_review_scores` — формулировка пункта, блок, названия и оба порядковых номера на момент сохранения. Backfill из текущего шаблона, затем NOT NULL и ограничения длины, плюс индекс под чтение карточки |
| `20260820130100_quality_save_snapshot.sql` | **Применена 20 августа 2026.** Вторая половина B2: RPC заполняет снимок при каждом сохранении; журнал правок берёт формулировку из снимка, а не из текущего шаблона |
| `20260820120000_quality_report_by_group.sql` | **Применена 20 августа 2026.** Фаза G1 аудита (ANL-01): `portal_quality_report_by_group` — средний процент по каждому блоку чек-листа на сотрудника за период, разворачивает снимок `group_scores` через `jsonb_each`. Тот самый разрез, который в Excel назывался «Сводная по рекрутерам» и из портала не строился вовсе. Блок без числа остаётся в выдаче с `avg_percent = null` |
| `20260820110000_quality_audit_actions.sql` | **Применена 20 августа 2026.** Фаза C5 аудита: значения `quality_review_created`/`quality_review_updated` в enum `portal_audit_action`. Отдельным файлом — новое значение enum нельзя использовать в создавшей его транзакции |
| `20260820110100_quality_review_audit.sql` | **Применена 20 августа 2026.** Фаза C5 (DATA-03): `portal_save_quality_review` пишет событие в `portal_audit_log`. У правки фиксируется «было → стало» по каждому изменённому пункту, переход статуса и сдвиг итога; баллы записываются так же, как их видит человек (`0`/`1`/`2`, `н/д`, `—`) |
| `20260820100000_quality_report_scored_count.sql` | **Применена 20 августа 2026.** Фаза C1 аудита (BUG-03): `portal_quality_report` отдаёт `scored_count` — сколько проверок дали числовой итог. Средний взвешивался на `reviews_count`, который включает строки без итога, и общий средний по разделу уезжал. `drop + create`, а не `create or replace`: состав колонок у `returns table` через replace не меняется; `EXECUTE` выдан заново, при drop гранты теряются |
| `20260819120100_quality_employee_identity.sql` | **Применена 19 августа 2026.** Фаза B4 (DATA-01): нормализация `employee_name`/`reviewer_name` при записи (края + схлопывание пробелов внутри), backfill существующих строк, два CHECK-инварианта и автосвязка `employee_user_id` по единственному совпадению ФИО с активной учёткой |
| `20260819110100_quality_text_limits.sql` | **Применена 19 августа 2026.** Фаза A аудита (SEC-03): 15 ограничений длины текстовых полей — 200 для имён и справочных значений, 500 для формулировки пункта, 1000 для заметки, 4000 для комментариев |
| `20260819100200_universal_call_checklist.sql` | **Применена 19 августа 2026.** Чек-лист звонка становится единым для всех проектов: общий шаблон (`project is null`) с 35 пунктами в 9 блоках, восемь проектных — в архив. Названия видов приведены к принятым в команде: «Прослушка КЦ», «Прослушка самоотказов». Применение через Management API прошло дважды (повтор запроса), из-за чего повторный прогон упал на уникальном индексе `quality_checklists_kind_common_key`, а шаг переименования пришлось досылать отдельно — на чистой базе (CI) файл выполняется штатно одним проходом |
| `20260819100100_align_quality_projects.sql` | **Применена 19 августа 2026.** Названия проектов в шаблонах приведены к общему справочнику портала (`candidate_list_options`, `list_type = project`): «Бургер кинг» → «Бургер кинг Россия», «Яндекс лавка» → «Яндекс Лавка», «Газпром» → «Газпромнефть», «МД» → «Мастер Деливери», «Самокат местные» → «Самокат». До этого чек-листы звонка не подбирались ни к одному проекту вовсе. «Самокат вахта» заархивирован (решение бизнеса: скрипты по должностям и типу занятости не разделяем). «Криспи» намеренно не тронут — такого проекта в справочнике нет |
| `20260821110000_portal_roles_okk_marketolog.sql` | **Применена 21 августа 2026.** Две новые роли портала: `okk` (ОКК) и `marketolog` — значения enum `portal_user_role`. Отдельным файлом от seed'а: новое значение enum нельзя использовать в создавшей его транзакции |
| `20260821110100_seed_okk_marketolog_permissions.sql` | **Применена 21 августа 2026.** 24 строки в `portal_section_permissions` (по 12 на роль), **все три флага выключены**. Права новых ролей назначает руководитель в «Настройки → Доступы»; строки заводятся потому, что `portal_admin_set_section_permission` умеет только обновлять готовую строку (`P0002`, если её нет) |
| `20260909100000_address_schedule_types.sql` | **Применена 9 сентября 2026** (`db query --linked -f`, версия дописана в `supabase_migrations.schema_migrations` вручную; типы регенерированы штатной командой и совпали с ручной правкой). `addresses` `+schedule_types text[] NOT NULL DEFAULT '{}'` с `CHECK (schedule_types <@ array[...])` на те же семь значений, что у `schedule_type`. Список актуальных графиков объекта, который собирает импорт: на одном адресе тикеты разных должностей несут разные графики, и раньше все, кроме первого, терялись. Ручное поле `schedule_type` не трогается — новое живёт рядом. Аддитивная и идемпотентная (`add column if not exists`, `drop constraint if exists` перед `add constraint`), данные не мигрируются: у существующих карточек список пуст, пока по ним не пройдёт импорт |

### Роли «ОКК» и «Маркетолог» — применены к бою 21 августа 2026

Две миграции применены по одной тем же способом, что и TASK-013:
`npx supabase db query --linked -f <файл>` (`db push` в этой среде
по-прежнему не используется). Порядок обязателен — `20260821110000`
создаёт значения enum, `20260821110100` их использует, между ними должна
пройти граница транзакции.

Проверено после применения: enum `portal_user_role` — шесть значений
(`head, coordinator, manager, recruiter, okk, marketolog`);
`portal_section_permissions` — 72 строки с `project is null`, по 12 на
роль, у `okk` и `marketolog` ноль включённых флагов, у четырёх прежних
ролей счётчики не изменились (`head` 12/12/12, `coordinator` 11 view,
`manager` 8 view / 6 edit, `recruiter` 5 view / 4 edit);
`portal_role_sections('okk')` и `('marketolog')` возвращают пустой массив,
а `portal_role_permissions('okk')` — все 12 ключей, то есть матрица
доезжает до интерфейса целиком и переключатели в «Доступах» работают.

Версии дописаны в `supabase_migrations.schema_migrations` вручную (`db
query` историю не пишет), после чего `db push --linked --dry-run` отвечает
`Remote database is up to date`. Типы регенерированы штатной командой;
единственное расхождение с ручной правкой — перенос строк в массиве
`Constants.public.Enums.portal_user_role`, состав совпал.

### TASK-013 «Контроль качества» — применена к бою 19 августа 2026

Девять миграций. Применены **не** через `db push`: он в этой среде до базы
не доходит — процесс висит клиентски (пять минут, ~1.7 с CPU, ни одной
сессии в `pg_stat_activity`), а в тех запусках, где всё же подключался,
падал с `LegacyDbPushApplyError`. Один такой запуск оставил на сервере
backend в состоянии `idle in transaction` с незакрытой вставкой в
`schema_migrations`; он держал `RowExclusiveLock`, и следующая попытка
упала уже с `lock timeout (55P03)`. Backend снят
`pg_terminate_backend`, незакоммиченная транзакция откатилась.

Рабочий путь — `npx supabase db query --linked -f <файл>` по одному файлу
(идёт через Management API, а не через прямое подключение), с проверкой
после каждого. Версии дописаны в `supabase_migrations.schema_migrations`
вручную: этот способ историю не пишет. После дозаписи
`db push --linked --dry-run` отвечает `Remote database is up to date`.

**Находка, из-за которой появилась девятая миграция.** Сразу после
`20260818100300` фактические права на пяти новых таблицах оказались не
теми, что выданы поимённо: у `anon` **и** `authenticated` — полный набор
`SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER`. Причина —
legacy-поведение `auto_expose_new_tables` на боевом проекте: оно
**всё ещё включено** и выдаёт права на каждый `CREATE TABLE`. Явный `GRANT`
это не отменяет — GRANT только добавляет, а выданное было надмножеством.

Почему это существенно: RLS закрывает четыре обычные операции (политик для
`anon` нет вовсе), но **`TRUNCATE` мимо RLS проходит** — это табличная
привилегия, политики к ней не применяются. То есть право стереть таблицу
целиком было выдано роли публикуемого ключа. Устранено миграцией
`20260818100800`; после неё `scripts/verify-grants.sql`, выполненный против
боевой базы, отработал без исключений.

**Практический вывод в правило 8 выше:** миграция, создающая таблицу,
обязана начинаться с `REVOKE`, а не сразу с `GRANT`, и проверка
фактических прав после применения — обязательный шаг. SEC-3 вычистил права
у существовавших тогда таблиц, но сам триггер платформы не отключал.

**Типы регенерированы** штатной командой и сверены с ручной правкой: по
`quality_*` и обеим RPC расхождений нет ни одного. Заодно вскрылось, что
файл отставал от фазы D (TASK-012) — в нём не было
`portal_admin_list_section_permissions`, `portal_admin_set_section_permission`,
`portal_admin_set_user_projects`, `portal_role_permissions`, полей
`all_projects`/`permissions` у `portal_admin_list_users` и двух значений
enum `portal_audit_action`. Регенерация это исправила.

### Фаза D — применена к бою 13 августа 2026

Три миграции применены по одной, с проверкой после каждой. Порядок был
обязателен: `20260813100000` создаёт значения enum, `20260813100200` их
использует — между ними должна пройти граница транзакции, поэтому по
одному файлу, а не одним куском.

Проверено после применения: enum `portal_audit_action` — 11 значений,
ограничение `portal_users_projects_not_empty` ослаблено до
`all_projects or cardinality(projects) > 0`, `portal_role_permissions()`
отдаёт 11 ключей, `portal_admin_list_users()` пересоздана с
`all_projects`/`permissions`, три админские RPC на месте и
`security definer`.

Порядок выката кода и миграций: код фазы D уехал на Vercel автодеплоем
**раньше** миграций (сразу по push). Сломать это не могло — у middleware
есть запасной путь на `roles.ts`, дающий тот же ответ, что и baseline
матрицы, — но правильный порядок обратный: сначала миграции, потом код.

### SEC-3 — применена к бою 14 августа 2026

`20260813110000` перевела права с неявной автовыдачи платформы на явные
`GRANT` в миграции. Приёмка: `scripts/verify-grants.sql` прошёл против
боевой базы без единого нарушения (накануне тот же скрипт отвергал
состояние со 128 замечаниями). `anon` — ноль привилегий, `authenticated` —
16 таблиц и 52 привилегии ровно по составу политик, `service_role` —
полный набор сохранён, последовательность закрыта.

Осталась незакрытой проверка портала под живой учётной записью — см.
`tasks/backlog.md`, SEC-3.

### Фазы A и C новой модели доступа — применены к бою

Все восемь миграций применены к боевой базе **11 августа 2026**, по одной,
через `supabase db query --linked -f <файл>`, с проверкой после каждой.
Порядок был обязателен: `20260811100300` читает колонку из
`20260811100100`, `20260811100200` — таблицу из `20260811100000`, а C1–C4
вызывают функции из `20260811100200`.

Перед выкатом прогон CI (джоба `rls-tests`) подтвердил все восемь на
эфемерном Postgres — 59 RLS-тестов. Локально проверить нечем: на машине
разработки нет Docker.

Состояние production после выката:

| Проверка | Значение |
|---|---|
| Политик в `public` | **52** (было 50) |
| `select` → `portal_can_view_section` | 16 |
| запись → `portal_can_edit_section` | 36 |
| со старым `portal_can(...)` | **0** |
| с проектным гейтом | 33 (было 26, +7 от C4) |
| `using (true)` | 0 |
| `portal_role_sections()` | совпал с `roles.ts` побайтово для всех 4 ролей, включая порядок |
| `portal_section_permissions` | 44 seed-строки, 3 CHECK, RLS без политик |

**Важно про способ применения.** `supabase db query --linked -f` **не**
записывает версию в `supabase_migrations.schema_migrations` — именно так
возникала прежняя рассинхронизация (см. раздел ниже). После каждого файла
версия дописывалась вручную:

```sql
insert into supabase_migrations.schema_migrations (version)
values ('<version>') on conflict (version) do nothing;
```

Итог: 54 записи в истории против 54 файлов локально, расхождений нет.

**Откат — [`../ROLLBACK-access-control-v2.md`](../ROLLBACK-access-control-v2.md).**
Там готовые скрипты для обеих фаз: C1/C3 откатываются повторным выполнением
прежних файлов, C2 и C4 — выписанными кусками (их прежние определения лежат
внутри больших миграций, создающих таблицы), фаза A — отдельным скриптом с
защитой от неверного порядка.

Порядок обязателен: **сначала C, потом A**. Политики фазы C вызывают
`portal_can_view_section`/`portal_can_edit_section`, и удаление этих функций
с `cascade` снесло бы политики вместе с ними, оставив таблицы с включённым
RLS и без единой политики — то есть закрытыми наглухо.

## Августовское расхождение журнала и схемы

Обнаружено 8 августа 2026 при попытке `supabase db push --linked`: команда
отказалась выполняться (`LegacyDbPushMissingRemoteError`), а после
`--include-all` немедленно упала на `create table public.addresses` с
`ERROR: relation "addresses" already exists`. Проверка `information_schema`
показала, что **таблицы `addresses`, `vacancy_projects`/`vacancy_sections`/
`vacancy_fields`/`vacancy_attachments`/`vacancy_history`,
`project_import_configs`, `staffing_demand_imports`,
`address_demand_history` уже существуют** на боевой базе — то есть миграции
`20260729130000`…`20260807100300` (17 файлов) физически применены, но не
записаны в `supabase_migrations.schema_migrations` (последняя учтённая там
запись — `20260803150000`). Судя по всему, все они выполнялись вручную через
SQL Editor Supabase, а не через `supabase db push`.

Три миграции `20260808100000`…`20260808100200` из этой находки применены
точечно, через `supabase db query --linked -f <файл>` по одному, а не через
`db push` — с проверкой каждого шага (`pg_enum`/`information_schema.columns`)
после применения.

**Августовская рассинхронизация устранена** (8 августа 2026): `supabase migration repair
--linked` не смог подключиться из этой среды (нужно прямое подключение к
Postgres на 5432/6543, а окружение видит только HTTPS до Management API,
которым пользуется `db query`) — `LegacyDbExecError: Connection error` на
каждой попытке. Вместо этого 20 недостающих версий (17 старых + 3 из этой
задачи) дописаны напрямую тем же путём, что и обычно работал —
`supabase db query --linked`:

```sql
insert into supabase_migrations.schema_migrations (version)
values ('20260729130000'), ..., ('20260808100200')
on conflict (version) do nothing;
```

`name`/`statements` оставлены `NULL` — так же, как у остальных строк
таблицы на тот момент (репозиторий никогда их не заполнял, значит это не
отступление от нормы). Проверено: `supabase migration list --linked`
показывает совпадение `local`/`remote` по всем миграциям, `supabase db push
--linked --dry-run` (без `--include-all`) отвечает `"Remote database is up
to date."` — результат относится к августовской сверке.
В декабре состав версий снова разошёлся, см. таблицу выше.

## Миграция `20260728120000_portal_auth.sql`: что учесть при применении

Самая крупная миграция проекта — она меняет модель доступа целиком.

1. **Требуется `pgcrypto`.** Расширение ставится идемпотентно (`extensions`,
   иначе `public`), функции работают с `search_path = public, extensions`.
2. **Старые политики удаляются.** `authenticated_*` на `candidates`,
   `candidate_list_options`, `staffing_demand`, `staffing_demand_rows`,
   `staffing_demand_history` заменяются на `portal_*` с проверкой
   `portal_can()`. Откат = обратная миграция, а не правка этой.
3. **Сразу после применения данные не читаются никем** — пока не создан
   первый пользователь и портал не выдаёт JWT. Это ожидаемо.
4. **Первый администратор заводится вручную, один раз**, из SQL-редактора
   Supabase (функция работает, только пока таблица пуста, используется только владельцем):

   ```sql
   select public.portal_bootstrap_admin('admin', 'Имя Фамилия', '<пароль>');
   ```

   Дальше пользователи создаются только в портале. Пароль в репозиторий и в
   документацию не попадает — в этом и смысл отдельной функции вместо
   засева дефолтной учётки.
5. При переходе C-5 подпись заменена на ES256. В текущем приложении
   нужен серверный `SUPABASE_JWT_PRIVATE_JWK`, в том числе для входа.
   См. [настройку окружения](../DEVELOPMENT.md).

6. **`database.types.ts` требует регенерации** после применения:
   `npx supabase gen types typescript --linked > src/lib/supabase/database.types.ts`.
   До этого новые таблицы и функции типизированы вручную в
   `src/lib/supabase/portalAuth.types.ts`.

## Backfill: принятое соглашение

Три миграции от `20260727` добавляли обязательную колонку `position` в таблицы
с уже существующими данными. Принятое решение — backfill значением `'Курьер'`
(самая массовая должность), затем `set not null`.

Сознательная цена: единственная запись в `staffing_demand_history`, сделанная
до появления должностей, задним числом получила `position = 'Курьер'`, хотя
к этой должности отношения не имела. Выбрано ради того, чтобы `position` был
`NOT NULL` во всех трёх таблицах и в коде нигде не появлялась ветка
`if (position === null)`.

## Чего в схеме пока нет

Осознанно отложено, зафиксировано в [`../tasks/backlog.md`](../tasks/backlog.md):

- ограничения доступа к отдельным полям кандидата (доступ по проектам реализован в H-6),
- очистки истёкших строк `portal_sessions`;
- журнала изменений кандидатов **и адресов** (полноценный построчный аудит,
  как у потребности, есть только у неё и у пользователей). У `addresses` пока
  только снимок «кто/когда» в самой строке (`created_by*`/`updated_by*`) — не
  замена полной истории, задел на следующую задачу;
- `updated_by` в `candidates`/`staffing_demand*` — известно только *когда*
  изменено, не *кем* (у `addresses` это уже решено, см. выше);
- ограничений длины у текстовых полей;
- партиционирования и политики хранения для растущей `staffing_demand_history`
  и `address_demand_history` (один хранит события, другой обновляемые снимки по дате, без плана
  автоматического архивирования; для `address_demand_history` политика
  хранения и масштабируемость на несколько лет уже разобраны в `schema.md`,
  но само партиционирование не реализовано — не нужно на текущем объёме).

`20260729130000_create_addresses.sql` (и две последующие), `20260728120000_portal_auth.sql`,
`20260731100000_rates_list_types.sql`…`20260731100300_update_portal_role_sections_rates.sql`
и `20260731120000_unify_project_free_text.sql` **применены к боевой БД**;
`database.types.ts` регенерирован — `addresses`, `rate_cards`/`rates`,
`portal_users`/`portal_sessions`/`portal_audit_log` и свободнотекстовые
`project` в `candidates`/`staffing_demand`/`addresses` в нём отражены (см.
`schema.md`). После применения `20260731120000` проверено читающим
запросом: во всех трёх таблицах 0 строк с `NULL`/пустым `project`, ни одно
значение не выпадает из `candidate_list_options` (`list_type = project`) —
перенос данных прошёл без потерь.

Технически применены не через `supabase db push` (в среде разработки
заблокирован прямой Postgres-протокол, порты 5432/6543 — доходит только
HTTPS до Management API), а вручную через SQL Editor Supabase, с ручной
регистрацией версий в `supabase_migrations.schema_migrations` — файлы
миграций от этого не отличаются от применённых штатным способом.

**`20260805100000`…`20260805100800` (TASK-010, «Описание вакансии»).**
Применение подтверждено 11 августа. Воспроизведение на чистой базе
сохраняет порядок `20260805100000`…`20260805100600` (таблицы, триггеры, RLS, RPC), затем — обязательно
отдельно — `20260805100700` (`ALTER TYPE ... ADD VALUE`, Postgres не
позволяет использовать новое значение в той же транзакции), затем
`20260805100800` (засев категорий). После применения — регенерация типов и
проверка под всеми четырьмя ролями по чек-листу.

**`20260805110000_add_demand_import_support.sql` применена к боевой БД** —
подтверждено ручным прогоном импорта через интерфейс (создались записи в
`project_import_configs`/`staffing_demand_imports`).

Все три миграции `20260807*` **идемпотентны** (`add column if not exists`,
`create index if not exists`, `drop constraint if exists`, jsonb-`||` вместо
перезаписи): порядок применения здесь не отслеживается раннером, файлы
запускаются руками через SQL Editor, поэтому повторный запуск не должен
падать с `42701: column already exists`.

`20260807100000_addresses_import_source.sql`,
`20260807100100_lavka_conditions_mapping.sql` и
`20260807100200_import_sync_mode.sql` зарегистрированы в журнале.
Первый файл добавляет источник карточки и связь с импортом, второй меняет
конфигурацию, третий поддерживает синхронизацию. При первоначальном
переносе `source` и `import_id` в типах временно описали вручную.
Для проверки типов после изменения схемы обязательна штатная регенерация.

Колонки `address`/`source`/`import_id` в `staffing_demand` после смены
цели импорта не используются (их заполняет только ручной ввод значениями
по умолчанию). Они ничего не ломают; удаление — отдельная задача, если
понадобится чистка схемы.

**`20260807100300_address_demand_history.sql` применена к боевой БД**
(7 августа 2026, SQL Editor). Применение потребовало двух правок уже
написанного файла — оба нашлись только на реальном Postgres, ни разбор
плана, ни `typecheck`/`lint`/`test`/`build` (проверяют TS, не SQL) их не
могли поймать:

1. `42601: syntax error at or near "position"` в списке колонок `returns
   table`. `position` — зарезервированное слово Postgres
   (`POSITION(x IN y)`): как обычная колонка таблицы оно проходит без
   кавычек (`addresses`/`candidates`/`staffing_demand` уже так делают), но
   список колонок `returns table`/параметров функции разбирается по более
   строгим правилам, где это же слово без кавычек не проходит. Исправлено
   явными кавычками — `"position" text` — только в этом одном месте;
   везде в теле функции (`m.position`, `group by ... position`, `as
   position`) слово стоит в более permissive контексте (ссылка на колонку/
   алиас результата) и кавычек не требует.
2. `42883: function max(uuid) does not exist`. `uuid` поддерживает
   операторы сравнения (сортируется, участвует в `<`/`>`), но Postgres не
   регистрирует для него агрегат `max()`, в отличие от `text`/`int`/
   `timestamp`. Исправлено кастом через text: `max(import_id::text)::uuid`
   — какой конкретно `import_id` из нескольких адресов группы попадёт в
   отчёт, не имеет значения (поле нигде не читается бизнес-логикой
   «Потребности», только частью формы `StaffingDemandRow`), важно только
   не упасть.

Заодно, не дождавшись отдельной ошибки, добавлен явный `::integer` на
`sum(required_count)` — `sum(integer)` в Postgres возвращает `bigint`, а
`planned_count` в `returns table` объявлен `integer`; без каста это почти
наверняка следующая ошибка того же класса (`структура запроса не совпадает
с типом результата функции`).

`EXPLAIN ANALYZE select * from staffing_demand_effective(...)` на реальном
окне дат (подтверждение `Index Scan` по `idx_address_demand_history_date`,
не `Seq Scan`) и регенерация `database.types.ts` — ещё не сделаны, см.
`docs/tasks/current.md`.

`20260801100000_login_rate_limit.sql` **применена к боевой БД** (read-only
проверка раздела 1.2 подтверждена через SQL Editor).
`20260802200000_login_rate_limit_revoke_anon.sql` (фаза 3) — **применена**.
C-3/C-4 закрыты полностью.
См. следующий раздел, там же порядок выката.

## Миграция `20260801100000_login_rate_limit.sql`: трёхфазный выкат

> Пошаговая инструкция выката с точками отката, чек-листом ручного
> тестирования и разбором ложноположительных проверок —
> [`../ROLLOUT-login-rate-limit.md`](../ROLLOUT-login-rate-limit.md).
> Ниже — состав фаз и обоснование порядка.

Единственная миграция в проекте, которую **нельзя выкатывать одним шагом
вместе с кодом**. Причина: она меняет сигнатуру `portal_login` и вводит
доверенную роль, а неверный порядок оставит портал без возможности войти —
и чинить это придётся ещё одной миграцией.

### Фаза 1 — эта миграция

Только расширение возможностей. `anon`-гранты на `portal_login`,
`portal_session_context` и `portal_logout` **сохраняются**, старый путь
продолжает работать. Приложение при этом ничего не замечает: новый параметр
`p_ip` имеет значение по умолчанию, и существующий вызов с тремя
именованными аргументами остаётся корректным.

Защита в этой фазе ещё **не действует**: пока код не передаёт `p_ip`,
ограничение по источнику неактивно. Это осознанно — фаза 1 отвечает только
за то, чтобы ничего не сломать.

После применения — перезагрузить кэш схемы PostgREST (в Supabase это
происходит автоматически по событию DDL; если RPC отвечает «function not
found», подождать или дёрнуть `notify pgrst, 'reload schema'`).

#### Проверка после применения

Скрипт ниже писался в расчёте на отдельный стенд — он намеренно создаёт
неудачные попытки входа и безопасен только в этом смысле (использует
заведомо несуществующий логин), но пишет в `portal_login_attempts`.
**Отдельного стенда в проекте нет** (единственная база — она же боевая),
поэтому фактически была выполнена только **read-only часть** (пункты 1–2:
существование объектов, роль, гранты) — через SQL Editor, вручную, без
записи. Полный скрипт ниже оставлен как справочный и как инструкция для
среды, где стенд появится.

Поведенческая часть (пункты 3–7 ниже, а также срабатывание лимита и сброс
счётчика) верифицирована иначе — не этим скриптом, а прямым поведенческим
тестированием на production после деплоя фазы 2: см.
[`../ROLLOUT-login-rate-limit.md`](../ROLLOUT-login-rate-limit.md), раздел
«Итоги проверки фазы 2».

```sql
-- 1. Объекты на месте
select to_regclass('public.portal_login_attempts')            as table_ok,
       to_regprocedure('public.portal_login(text,text,text,text)') as login_4arg,
       to_regprocedure('public.portal_login(text,text,text)')      as login_3arg_gone,
       exists(select 1 from pg_roles where rolname = 'portal_auth_caller') as role_ok;
-- ожидается: table_ok и login_4arg заполнены, login_3arg_gone = NULL, role_ok = true

-- 2. Роль выдана authenticator и не имеет грантов на таблицы
select r.rolname as member
from pg_auth_members m
join pg_roles r on r.oid = m.member
join pg_roles g on g.oid = m.roleid
where g.rolname = 'portal_auth_caller';
-- ожидается: authenticator

select count(*) as table_grants
from information_schema.role_table_grants
where grantee = 'portal_auth_caller';
-- ожидается: 0

-- 3. Старый путь работает: три именованных аргумента, p_ip по умолчанию
select public.portal_login('нет-такого-логина', 'x', 'smoke-test') ->> 'reason';
-- ожидается: invalid_credentials

-- 4. Ограничение по источнику: 12 неудач с одного IP
do $$
begin
  for i in 1..12 loop
    perform public.portal_login('нет-такого-логина', 'x', 'smoke', '203.0.113.7');
  end loop;
end
$$;

select public.portal_login('нет-такого-логина', 'x', 'smoke', '203.0.113.7') as throttled;
-- ожидается: {"ok": false, "reason": "throttled", "retry_after": <секунды>}

-- 5. Другой источник не затронут — это и есть проверка, что C-4 не вернулся
select public.portal_login('нет-такого-логина', 'x', 'smoke', '198.51.100.4') ->> 'reason';
-- ожидается: invalid_credentials (НЕ throttled)

-- 6. В журнал попытки по несуществующему логину не пишутся (вторая половина C-3)
select count(*) as should_be_zero
from public.portal_audit_log
where action = 'login_failed' and details ->> 'login' = 'нет-такого-логина';
-- ожидается: 0

-- 7. Ретенция выполняется
select public.portal_purge_login_attempts(interval '0 seconds') as deleted;
-- ожидается: число удалённых строк > 0
```

Отдельно, под реальной учётной записью стенда, проверить **сброс счётчика
успешным входом**: сделать 10+ неудач с одного IP по существующему логину,
затем войти верно с того же IP — следующая попытка не должна получать
`throttled`. Это самостоятельный сценарий, потому что он проверяет
единственное место, где неудачи удаляются.

### Фаза 2 — код

Сервер начинает подписывать JWT с `role = portal_auth_caller` и передавать
IP в `p_ip`. **Деплоить только после подтверждённого применения фазы 1** —
иначе вызов уйдёт в несуществующую четырёхаргументную сигнатуру, и вход
перестанет работать. Репозиторий на `main` автодеплоится на Vercel, поэтому
код фазы 2 не должен попадать в `main` раньше применения миграции.

**Влито в `main` и задеплоено** (fast-forward `feat/auth-phase-2` → `main`,
коммит `0206a94`) — после подтверждённого применения фазы 1. Ветка была не
осторожностью, а механизмом: она делала «не выкатить раньше миграции»
свойством репозитория, а не тем, что надо помнить.

Что в ней сделано:

| Файл | Изменение |
|---|---|
| `lib/auth/jwt.ts` | `signPortalServiceJwt()` — отдельно от пользовательского токена, без `sub`/`sid`, с кэшем на 5 минут. Механика подписи вынесена в `signHs256()`; payload пользовательского токена не изменился |
| `lib/auth/session.ts` | `authDb()` ходит под `portal_auth_caller` через опцию `accessToken`; у `login()` появился обязательный аргумент `ip` |
| `app/api/auth/login/route.ts` | IP из `x-forwarded-for` (первое значение); ответ `429` с заголовком `Retry-After` и точным сроком в тексте |
| `lib/supabase/portalAuth.types.ts` | `retry_after` в `PortalLoginResult`, `p_ip` в аргументах RPC |

**Историческое поведение до C-5 при отсутствии `SUPABASE_JWT_SECRET`.** Раньше
middleware обходился без него (секрет требовался только маршруту
`/api/auth/token`), и портал грузился, но не показывал данные. Теперь
`session.ts` импортирует `jwt.ts`, поэтому при незаданном секрете middleware
падает с понятной ошибкой на каждом запросе. Это по-прежнему fail-closed —
внутрь никто не попадает, — и диагностируется лучше прежнего молчаливого
цикла редиректов на `/login`. Но переменная стала обязательной для работы
портала целиком, а не для одного маршрута.

**Проверено руками после деплоя фазы 2 в production** — вход, неверный
пароль, срабатывание ограничения и рост `retry_after` (2→4→16 с), лимит
по источнику, а не по логину, другой источник не пострадал, сброс счётчика
успешным входом воспроизведён точным сценарием (3 неудачи → успех →
обычная 401, не 429). Полная таблица —
[`../ROLLOUT-login-rate-limit.md`](../ROLLOUT-login-rate-limit.md).
Не проверено: отключённая учётка, истёкшая/отозванная сессия отдельным
сценарием (сессии в целом работают, но именно эти два состояния не
воспроизводились специально) — не блокирует фазу 3, полноты ради стоит
пройти при следующей возможности.

### Фаза 3 — `20260802200000_login_rate_limit_revoke_anon.sql`

**Применена 2 августа 2026.** `revoke execute ... from anon` на всех трёх
функциях. Проверено `curl` до/после на каждой из трёх: анонимный вызов
теперь отвергается ошибкой прав (`42501 permission denied`), тогда как
вызов через приложение (роль `portal_auth_caller`) продолжает получать
обычный бизнес-ответ. Регрессий в лимите частоты и заголовках после смены
прав не обнаружено. Реальный вход под тестовой учёткой после применения
подтверждён отдельно. **C-3 и C-4 из `AUDIT-2026-07-31.md` закрыты.**

### Ретенция

**Настроена и подтверждена** 3 августа 2026. `pg_cron` не был включён в
проекте вовсе (`relation "cron.job" does not exist` при первой попытке
проверки) — включён через `create extension if not exists pg_cron;`,
затем заведено задание:

```sql
select cron.schedule('portal-purge-login-attempts', '0 * * * *',
                     $$ select public.portal_purge_login_attempts() $$);
```

Подтверждено `select * from cron.job`: `jobname = 'portal-purge-login-attempts'`,
`schedule = '0 * * * *'`, `active = true`. Без этого `portal_login_attempts`
росла бы неограниченно — эта часть C-3 тоже закрыта.

## Миграция `20260910120000_login_allow_email.sql`: логин-почта

**Применена к боевой БД 10 сентября 2026** (`db query --linked -f`, как
TASK-013 и роли ОКК/Маркетолог; версия дописана в
`supabase_migrations.schema_migrations` вручную — `db query` историю не
пишет). Проверено после применения: `pg_get_constraintdef` для
`portal_users_login_format` показывает новое выражение. Схема таблиц не
менялась — регенерация `database.types.ts` не требуется.

Прежний формат логина `^[a-z0-9._-]{3,32}$` не пропускал рабочую почту:
ни `@`, ни длину больше 32 символов. Учётки в компании заводят по почте
(`hr39@outsourcing-kadrov.ru`), поэтому формат расширен до «короткое имя
**или** адрес почты»:

```
login ~ '^[a-z0-9._+-]{1,64}(@[a-z0-9-]+(\.[a-z0-9-]+)+)?$'
and char_length(login) between 3 and 100
```

Длина проверяется отдельным условием: в самом выражении с необязательной
доменной частью общую длину не задать. Домен обязан содержать точку —
`hr39@localhost` не логин.

Миграция трогает три места: CHECK `portal_users_login_format`,
`portal_admin_login_available()` и `portal_admin_create_user()`.
`portal_bootstrap_admin()` оставлена как есть — первый руководитель уже
создан, функция одноразовая. Существующие логины под новый формат подходят,
backfill не нужен.

Правило продублировано в `src/components/portal/sections/settings/userForm.ts`
(`LOGIN_PATTERN`, `MIN_LOGIN_LENGTH`, `MAX_LOGIN_LENGTH`) — менять надо в
обоих местах, рассинхронизацию не поймают ни типы, ни тесты.

### 20261210130000 — общий редактор тайных проверок (есть в журнале БД)

Расширяет ограничение номера проверки на координаторов, сохраняет источник и критерии в атомарной RPC, добавляет серверные диагностические метрики. История не обновляется. В журнале БД имеет версию `20261210105955`.

### 20261210130100 — проектные шаблоны ОРП (есть в журнале БД)

12 вкладок, 243 критерия, формулы, шкалы и легенды, без импортирования проверок. Самокат Кухни и Вело — отдельные направления проекта Самокат. Мастер Деливери (скрытая вкладка) и Кранчи Дрим (нет активного проекта) архивны; остальные включаются только при наличии проекта в справочнике. Старые проверки не затрагиваются.
