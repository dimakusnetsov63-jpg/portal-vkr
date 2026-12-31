# База данных (Supabase / Postgres)

Схема описана по реальным миграциям в
[`../supabase/migrations/`](../../supabase/migrations/) и сгенерированным типам
[`../src/lib/supabase/database.types.ts`](../../src/lib/supabase/database.types.ts).
Секреты, реальный URL проекта и значения ключей сюда не записываются.

Источник истины — миграции. Если что-то не подтверждено миграцией или типами,
это явно отмечено ниже.

## Таблицы

На 16 декабря 2026 в каталоге `public` подключённой БД 37 таблиц.
Проверены метаданные, без чтения пользовательских записей.
[Сопоставление миграций](migrations.md#сверка-журнала-16-декабря-2026)
объясняет, какие объекты отсутствуют в локальной истории. Полная матрица
действий по таблицам — в [policies.md](policies.md#состав-политик-по-таблицам).

Учётными записями Supabase Auth портал не управляет: с июля 2026 портал ведёт
пользователей сам (см. [ADR-004](../architecture/decisions/ADR-004-portal-auth.md)).

### `public.candidates`

Кандидаты раздела «Кандидаты». Soft-delete через `archived_at`, физического
удаления нет.

| Поле | Тип | Null | Примечание |
|------|-----|------|-----------|
| `id` | uuid | not null | PK, `gen_random_uuid()` |
| `external_id` | text | nullable | Бизнес-ID, вводится вручную, **не уникален** |
| `full_name` | text | **not null** | ФИО одной строкой |
| `project` | text | **not null** | Свободный текст, подсказки — `candidate_list_options` (`list_type = project`). До `20260731120000_unify_project_free_text.sql` было enum `candidate_project` (12 жёстких значений) — переведено на общий с «Адресами»/«Потребностью»/«Ставками» управляемый список, расширяется в Настройках без миграции |
| `city` | text | nullable | |
| `position` | text | nullable | Должность. Свободный текст, подсказки — `candidate_list_options` (`list_type = position`) |
| `stage` | enum `candidate_stage` | nullable | NULL = стадия ещё не достигнута |
| `recruiter` | text | nullable | Свободный текст (подсказки — в справочниках) |
| `manager` | text | nullable | Свободный текст |
| `coordinator` | text | nullable | Свободный текст |
| `source` | text | nullable | |
| `phone` | text | nullable | Text (может содержать `+`, скобки, доб.), не уникален |
| `telegram_tag` | text | nullable | |
| `max_tag` | text | nullable | |
| `comment` | text | nullable | |
| `has_medical_book` | boolean | nullable | `true`=есть, `false`=нет, `null`=не указано |
| `salary_card` | text | nullable | Свободный текст, фикс. списка банков нет |
| `invitation_at` | timestamptz | nullable | |
| `registration_at` | timestamptz | nullable | |
| `first_shift_at` | timestamptz | nullable | Используется в метрике «Успешно вышли» |
| `termination_reason` | text | nullable | Причина увольнения. Свободный текст, подсказки — `candidate_list_options` (`list_type = termination_reason`). С `20260808100200_add_candidate_termination_fields.sql` |
| `terminated_at` | timestamptz | nullable | Дата увольнения. С той же миграции |
| `return_reason` | text | nullable | Причина возвращения кандидата после увольнения. Свободный текст, подсказки — `candidate_list_options` (`list_type = return_reason`). С той же миграции |
| `created_at` | timestamptz | not null | `default now()` |
| `updated_at` | timestamptz | not null | `default now()`, обновляется триггером |
| `archived_at` | timestamptz | nullable | NULL = активный; заполнено = архивирован |

**Индексы:** по большинству фильтруемых полей (project, stage, city,
recruiter, manager, coordinator, датам включая `terminated_at`, phone,
telegram_tag, max_tag, has_medical_book, created_at, archived_at) + GIN
trigram-индекс по `full_name` (`pg_trgm`) для поиска по части имени.
`termination_reason`/`return_reason` без индекса — описательный текст, не
используется в фильтрах, как `comment`/`salary_card`.

**Триггер:** `trg_candidates_set_updated_at` — ставит `updated_at = now()`
перед каждым `UPDATE`.

### `public.candidate_list_options`

Редактируемые списки-подсказки для свободнотекстовых полей кандидата
(recruiter/manager/coordinator/city/position). **Не ограничивает** значения в
`candidates.*` — только курирует подсказки в выпадающих списках.

Справочник **должностей** (`list_type = position`) общий для всех проектов:
любая должность может использоваться на любом проекте. Засеян 21 значением
(Курьер, Сборщик, Кладовщик, Кассир, Повар, Бариста, Уборщик, Экспедитор,
Контроллер-кассир, Продавец, Кухонный рабочий, Грузчик, Оператор кухни,
Оператор АЗС, Авто, Вело, Электровело, Пеший, Мото, Универсал, Вахта) —
список намеренно плоский, каким его задал бизнес. Пополняется и
включается/выключается в Настройках без миграции.

| Поле | Тип | Null | Примечание |
|------|-----|------|-----------|
| `id` | uuid | not null | PK, `gen_random_uuid()` |
| `list_type` | enum `candidate_list_type` | **not null** | Какому полю кандидата соответствует |
| `value` | text | **not null** | Значение-подсказка |
| `sort_order` | integer | not null | `default 0`, ручной порядок (↑/↓ в Настройках) |
| `is_active` | boolean | not null | `default true`; `false` = скрыт из подсказок, но остаётся в БД |
| `created_at` | timestamptz | not null | `default now()` |

**Ограничение:** `unique (list_type, value)` — в рамках одного типа значения
не повторяются. **Индексы:** по `list_type` и по `(list_type, sort_order)`.

### `public.staffing_demand`

Плановая потребность в персонале по проекту/городу/должности/дню для раздела
«Потребность». **Без soft-delete** —
очистка ячейки в UI физически удаляет строку, значение обновляется обычным
upsert.

| Поле | Тип | Null | Примечание |
|------|-----|------|-----------|
| `id` | uuid | not null | PK, `gen_random_uuid()` |
| `project` | text | **not null** | Свободный текст, тот же справочник `candidate_list_options` (`list_type = project`), что у кандидатов. До `20260731120000_unify_project_free_text.sql` было enum `candidate_project` |
| `city` | text | **not null** | Свободный текст, без FK на `candidate_list_options` |
| `position` | text | **not null** | Свободный текст, подсказки — `candidate_list_options` (`list_type = position`), тот же справочник, что и у `candidates.position` |
| `demand_date` | date | **not null** | |
| `planned_count` | integer | **not null** | `check (planned_count >= 0)`; отсутствие строки = «не задано» |
| `address` | text | nullable | С `20260805110000_add_demand_import_support.sql`. Поле первой версии импорта. Текущий импорт пишет снимки в `address_demand_history`. `NULL` = потребность не привязана к конкретному адресу — весь ручной ввод и вся матрица «Потребность» до этой миграции именно такие. `NULL` ≠ `''` (пустая строка означала бы «адрес указан, но пуст») |
| `source` | text | **not null** | `default 'manual'`; `check (source in ('manual', 'excel'))` — откуда взялась строка |
| `import_id` | uuid | nullable | FK → `staffing_demand_imports.id` (`on delete set null`). Связь первой версии импорта. При ручном вводе остаётся `NULL` |
| `created_at` | timestamptz | not null | `default now()` |
| `updated_at` | timestamptz | not null | `default now()`, обновляется триггером |

**Ограничение:** `unique nulls not distinct (project, city, position, demand_date, address)`.
Ручные одиночные и массовые записи используют один и тот же ключ с
`address = NULL`. Повторный upsert обновляет одну строку. Миграция
`20261220213154_task_015_data_integrity.sql` завершится ошибкой, если
на целевой базе уже есть дубли. Их нужно согласовать до повторного запуска,
поскольку история не определяет автоматически, какое значение оставить.

**Почему без soft-delete.** После очистки в матрице не должно оставаться
значения. Триггер `trg_staffing_demand_history` сохраняет историю, в том числе
при физическом удалении. `trg_staffing_demand_set_updated_at` обновляет время
правки через `set_candidates_updated_at()`, а `demand_change_stamp` отмечает
изменение по проекту. PostgREST использует ограничение уникальности по пяти полям. Частичный индекс по `archived_at is null` требовал бы
учитывать предикат при разрешении конфликта.

**Эффективное чтение — не прямой `SELECT` из этой таблицы.** С миграции
`20260807100300_address_demand_history.sql` раздел «Потребность» читает не
`staffing_demand` напрямую, а функцию `staffing_demand_effective(from, to)`
(см. `public.address_demand_history` ниже) — она подставляет вычисленную
сумму из `address_demand_history` там, где для ключа (project, city,
position, date) есть импортированная история, и обычную строку этой
таблицы во всех остальных случаях. Сама таблица `staffing_demand` не
меняется и остаётся единственным местом **записи** для ручного ввода —
функция только решает, что показать при чтении. Подробности и
бизнес-правило —
[`docs/requirements/demand.md`](../requirements/demand.md#потребность-из-импорта-адресов).

### `public.staffing_demand_rows`

Метаданные строки «проект+город+должность» в разделе «Потребность»: статус
и комментарий, **не привязанные к дате** — в отличие от `staffing_demand`,
где строка = проект+город+должность+дата. Запись создаётся только при
первом изменении статуса/комментария; её отсутствие в UI трактуется как
`status = active`, `comment = null`.

| Поле | Тип | Null | Примечание |
|------|-----|------|-----------|
| `id` | uuid | not null | PK, `gen_random_uuid()` |
| `project` | text | **not null** | Свободный текст, без FK и без обязательной связи со списком `candidate_list_options` — эта таблица независимо от других хранит статус/комментарий по тройке «проект+город+должность», её `project` не обязан совпадать буквально ни с чем (в отличие от `staffing_demand.project`, который с `20260731120000_unify_project_free_text.sql` берёт значения из общего списка) |
| `city` | text | **not null** | Свободный текст, без FK |
| `position` | text | **not null** | Свободный текст, без FK — определяет, к какой должности внутри города относится статус/комментарий |
| `status` | text | **not null** | `default 'active'`; `check (status in ('active','paused','closed'))` |
| `comment` | text | nullable | `check (comment is null or char_length(comment) <= 2000)`; приложение приводит `""` к `null` перед записью |
| `created_at` | timestamptz | not null | `default now()` |
| `updated_at` | timestamptz | not null | `default now()`, обновляется триггером |

**Ограничение:** `unique (project, city, position)` (расширен полем
`position`, до этого был `unique (project, city)`). **Индексы:** по
`project`, `city`, `status`. Отдельного индекса по `position` нет — тот же
принцип, что и в `staffing_demand`: уникальный констрейнт уже покрывает
нужные срезы.

**Триггер:** `trg_staffing_demand_rows_set_updated_at` — переиспользует
тот же `set_candidates_updated_at()`.

### `public.project_import_configs`

Какой парсер и какой маппинг колонок Excel использовать для проекта при
импорте потребности (`src/lib/imports/parsers/`). Для уже поддержанного формата
достаточно конфигурации. Новому парсеру нужна регистрация в коде.
Добавлена в `20260805110000_add_demand_import_support.sql`.

| Поле | Тип | Null | Примечание |
|------|-----|------|-----------|
| `id` | uuid | not null | PK, `gen_random_uuid()` |
| `project` | text | **not null** | Тот же свободный список, что `staffing_demand.project` |
| `parser_key` | text | **not null** | Ключ реализации `DemandParser` в `parserRegistry.ts` — не совпадает с `project` (проект может сменить парсер, оставшись тем же проектом) |
| `column_mapping` | jsonb | **not null** | Произвольный словарь "поле → заголовок колонки Excel". Форма зависит от парсера: для `genericColumnParser` — `{"city", "address", "position", "demand", "date"}`; для `parser_lavka.ts` — `{"task", "position", "demand", "date", "status"}` (см. комментарий в файле парсера) |
| `enabled` | boolean | not null | `default true` |
| `version` | integer | not null | `default 1` — записывается в историю импорта (`staffing_demand_imports.parser_version`) |
| `created_at` / `updated_at` | timestamptz | not null | `updated_at` обновляется триггером |

**Ограничение:** `unique (project, parser_key)`. Для проекта «Лавка»
реализован специализированный парсер (`lavka_v1`). Остальные проекты
(БК/Газпром/Купер) временно используют generic-парсер с одинаковым
маппингом колонок. После получения образцов Excel для каждого проекта будут
реализованы собственные `parser_*.ts` без изменения архитектуры импорта —
см. `docs/requirements/addresses.md`.

### `public.staffing_demand_imports`

Журнал загрузок потребности из Excel: кто, когда, каким парсером, сколько
строк обработано/импортировано/с ошибками, полный `error_log`/`warnings`.
Добавлена в `20260805110000_add_demand_import_support.sql`.

| Поле | Тип | Null | Примечание |
|------|-----|------|-----------|
| `id` | uuid | not null | PK, `gen_random_uuid()` |
| `created_at` | timestamptz | not null | `default now()` |
| `created_by` | uuid | nullable | FK → `portal_users.id` (`on delete set null`) |
| `created_by_login` | text | nullable | Снимок логина на момент импорта — переживает переименование/удаление учётки, как `portal_audit_log.actor_login` |
| `project` | text | **not null** | |
| `parser_key` / `parser_version` | text / integer | **not null** | Какой парсер и какой его версии использовался |
| `file_name` | text | **not null** | |
| `mode` | text | **not null** | `check (mode in ('replace', 'add', 'sync'))` — `sync` добавлен миграцией `20260807100200` |
| `demand_date` | date | nullable | Дата потребности, вручную введённая в форме импорта (никогда не читается из файла) — с миграции `20260807100300_address_demand_history.sql`. `NULL` у импортов, созданных до этой миграции |
| `dry_run` | boolean | not null | `default false` — «Проверить» без записи в базу |
| `total_rows` / `imported_rows` / `error_rows` / `new_rows` / `updated_rows` | integer | not null | `default 0` |
| `zeroed_rows` | integer | not null | `default 0` — сколько карточек обнулено как отсутствующие в файле; ненулевое только для `mode = 'sync'` |
| `status` | text | **not null** | `check (status in ('success', 'partial', 'failed', 'reverted'))` |
| `duration_ms` | integer | not null | `default 0` |
| `error_log` | jsonb | not null | `default '[]'`; массив `{rowNumber, reason}` |
| `warnings` | jsonb | not null | `default '[]'`; массив строк |

**Индексы:** по `created_at desc`, по `(project, created_at desc)`. Для чтения требуются просмотр адресов и настроек, для записи — редактирование
обоих разделов. Применяется `portal_has_project`.

**Отмена импорта.** `revertImport.ts` последовательно удаляет снимки,
пытается удалить созданные карточки и ставит `reverted`. Возможен частичный
результат. У адресов нет прямой DELETE-политики. Прежнее значение
`required_count` не сохраняется. [Ограничения](../requirements/addresses.md#известные-ограничения-импорта).

**Почему `status` через `CHECK`, а не enum:** список статусов проще
расширить (добавить значение) без миграции типа `ALTER TYPE ... ADD
VALUE` — просто пересоздать/дополнить `CHECK`. Сужение до конкретных
строковых значений на уровне TypeScript делает приложение
(`demandRowMeta.ts`), а не сгенерированные типы (там `status: string`).

**Не удаляется физически** — как и `candidate_list_options`, без
delete-политики: очистка комментария — это `UPDATE comment = null`, не
удаление строки; статус тоже меняется только через `UPDATE`.

### `public.address_demand_history`

Журнал снимков потребности по адресу и дате: сколько людей требовалось на
конкретном объекте на конкретный день, зафиксированное импортом из Excel
(«Адреса» → «Импорт потребности», обязательное поле «Дата потребности»).
Добавлена в `20260807100300_address_demand_history.sql`. **Не** дублирует
`addresses` — там всегда только текущее (последнее) значение
`required_count`; здесь — снимок на каждую дату, которая когда-либо
импортировалась.

| Поле | Тип | Null | Примечание |
|------|-----|------|-----------|
| `id` | uuid | not null | PK, `gen_random_uuid()` |
| `address_id` | uuid | **not null** | FK → `addresses.id` (`on delete restrict`) — снимки должны сохраняться при удалении карточки |
| `project` / `city` / `position` | text | **not null** | Свободный текст, снимок значений карточки на момент импорта — не FK на `addresses`, чтобы агрегирующий запрос `staffing_demand_effective()` мог группировать без join на `addresses` |
| `demand_date` | date | **not null** | Дата потребности из формы импорта, не из файла (см. `staffing_demand_imports.demand_date`) |
| `required_count` | integer | **not null** | `check (required_count >= 0)`. `0` — валидный снимок (адрес пропал из файла при `mode = 'sync'`), не отсутствие строки |
| `import_id` | uuid | nullable | FK → `staffing_demand_imports.id` (`on delete set null`) — каким импортом записан/обновлён этот снимок; используется для отмены импорта |
| `created_at` / `updated_at` | timestamptz | not null | `default now()`, `updated_at` — триггером `trg_address_demand_history_set_updated_at` (переиспользует `set_candidates_updated_at()`) |

**Ограничение:** `unique (address_id, demand_date)` — повторный импорт той
же даты обновляет существующий снимок (`upsert`,
`onConflict: "address_id,demand_date"`), а не создаёт новую строку.
**Индексы:** `(demand_date, project, city, position)` — **ведущая колонка
`demand_date`, не `project`**: `staffing_demand_effective()` фильтрует
историю целиком по диапазону дат без предиката по проекту (сам проект
разрезается на клиенте), поэтому индекс `(project, demand_date)` эту
выборку не обслужил бы — Postgres не может использовать составной индекс
по второй колонке без равенства/диапазона по первой; `(import_id)` — для
отмены импорта.

**Политика хранения.** Автоматического удаления или архивирования снимков
нет. Повторный импорт за дату обновляет снимок. Удаление возможно при отмене
по `import_id`. Физическое удаление адреса блокируется, пока у него есть снимки.
Переключение `archived_at` на карточке снимки не удаляет.

Партиционирование/перенос старых снимков в архив, если потребуется в
будущем, не изменит ни функцию `staffing_demand_effective()`, ни её
индексы — она и так читает только диапазон `demand_date`, ей неважно, в
одной таблице лежат старые строки или в отдельной партиции.

**Отмена при последующих импортах.** RPC `revert_staffing_demand_import`
удаляет снимки только отменяемого импорта и пытается удалить карточки,
созданные этим импортом. Если у карточки остался другой снимок, внешний ключ
блокирует операцию и транзакция сохраняет все записи. RPC также проверяет
права на проект, видимость адресов и изменение карточек после создания.

`lavka_items` (jsonb) хранит упоминания ЛПД, район, зону, график, метро,
имя файла и номер строки. Для одного ЛПД возможны несколько упоминаний.

**RLS.** Чтение требует просмотра `demand`, проекта и видимости адреса.
Для записи проверяются редактирование `addresses` и `settings` и проект.
См. [политики](policies.md).

#### Функция `public.staffing_demand_effective(p_from date, p_to date)`

Вычисляет «эффективную» потребность на диапазон дат: для каждого ключа
(project, city, position, date) берёт сумму из `address_demand_history`,
если она есть, иначе — обычную ручную строку `staffing_demand`. Не
таблица и не `VIEW` — обычная `language sql stable`-функция, вызывается
через `.rpc()` вместо `.from()` (единственная правка в
`staffingDemandRepo.listStaffingDemand`). Ничего не хранит сама и не
может «устареть» — результат всегда пересчитывается на момент вызова из
двух таблиц выше.

**Соединение — `FULL OUTER JOIN`, не `LEFT JOIN`/`UNION ALL`:**
`LEFT JOIN staffing_demand → history` потерял бы проекты без единой
ручной строки (например, «Яндекс Лавка» — вся её потребность только в
истории, обычный `LEFT JOIN` от `staffing_demand` эту сторону вообще не
увидел бы). `UNION ALL` + `WHERE NOT EXISTS` даёт тот же результат, но
упоминает агрегирующий подзапрос по истории дважды в одном запросе
(риск повторного вычисления) и дублирует список колонок в двух ветках
`SELECT`. `FULL OUTER JOIN` с `COALESCE`/`CASE` — один проход по каждой
стороне, колонки описаны один раз.

**Функция, не `VIEW`** — потому что предикат `WHERE demand_date BETWEEN
...` исторически хуже проталкивается Postgres через `FULL OUTER JOIN` во
внутренние подзапросы, чем через `LEFT`/`INNER JOIN`: обычная `VIEW` без
параметров рисковала бы агрегировать всю таблицу `address_demand_history`
целиком на каждый вызов вместо только видимого окна. Параметры
`p_from`/`p_to` в этой функции передаются в `WHERE` **обоих** подзапросов
до соединения явно, а не в надежде на оптимизатор — стоимость вызова
зависит от размера окна дат, не от объёма накопленной истории (при
типовом окне «Потребности», 59 дней, и 5000 адресах — ≈295 000 строк
сканируется индексом `(demand_date, ...)` независимо от того, сколько лет
истории накоплено всего). Побочный плюс: обычная `language sql` функция
по умолчанию выполняется с правами вызывающего (`SECURITY INVOKER` — так
всегда для Postgres, если явно не указан `SECURITY DEFINER`), поэтому RLS
обеих таблиц применяется как обычно, без специальных прав.

**Определяет `source`** результата как `'excel'`, если для ключа нашлась
история, иначе — `source` исходной строки `staffing_demand` (обычно
`'manual'`). UI использует это, чтобы залочить ячейку (`DemandCell.tsx`,
`locked` проп) — см. `docs/requirements/demand.md`.

### `public.staffing_demand_history`

Аудит изменений «Потребности»: количество (`staffing_demand`) и
статус/комментарий строки (`staffing_demand_rows`) — в одной общей таблице.
Пишется только `SECURITY DEFINER`-триггерами (`log_staffing_demand_change`,
`log_staffing_demand_rows_change`); клиент не может вставлять, менять или
удалять записи напрямую (RLS разрешает только `select`).

| Поле | Тип | Null | Примечание |
|------|-----|------|-----------|
| `id` | uuid | not null | PK, `gen_random_uuid()` |
| `staffing_demand_id` | uuid | nullable | id исходной строки `staffing_demand` на момент изменения, без FK — история переживает физическое удаление ячейки. `NULL` для записей о `staffing_demand_rows` |
| `project` | text | **not null** | |
| `city` | text | **not null** | |
| `position` | text | **not null** | Всегда заполнено (source-таблицы `position` тоже `NOT NULL`) |
| `demand_date` | date | nullable | **Заполнено** = запись о `staffing_demand` (количество на дату). `NULL` = запись о `staffing_demand_rows` (статус/комментарий, не привязаны к дате) — используется как различитель источника вместо отдельного поля |
| `old_quantity` / `new_quantity` | integer | nullable | Для записей о `staffing_demand` |
| `old_status` / `new_status` | text | nullable | Для записей о `staffing_demand_rows` |
| `old_comment` / `new_comment` | text | nullable | Для записей о `staffing_demand_rows` |
| `action` | enum `staffing_demand_history_action` | **not null** | `insert` / `update` / `delete` |
| `changed_by` | uuid | nullable | `auth.uid()` на момент изменения — подделать нельзя, пишет только `SECURITY DEFINER`-функция |
| `changed_at` | timestamptz | not null | `default now()` |

**Индексы:** `(project, city, demand_date, changed_at desc)` — история
конкретной ячейки; `(project, city, changed_at desc) where demand_date is
null` — история строки статуса/комментария (частичный индекс, до
добавления должности); `(project, city, position, changed_at desc)` —
основной запрос `DemandHistoryDrawer` после добавления должности (project +
city + position + свежие сверху).

**Не удаляется и не редактируется вручную** — только `insert` через
триггеры; для `authenticated` есть только `select`-политика.

**UI:** только действие «История изменений» в меню ячейки
(`DemandCellMenu` → `DemandHistoryDrawer`) читает эту таблицу, при
открытии, лениво, по конкретной ячейке (project+city+position+date).
Половина таблицы про `staffing_demand_rows` (статус/комментарий) пишется с
самого начала, но отдельного экрана истории для неё пока нет — осознанный
задел на будущее без изменения схемы.

### `public.addresses`

Ключ сопоставления при импорте не является уникальным ограничением БД.

Объекты подбора («Адреса»): один объект (даркстор/магазин/склад/ПВЗ/
ресторан/…) = одна карточка — в отличие от `staffing_demand`, без матрицы по
датам. Soft-delete через `archived_at`, как `candidates`; в UI представлен
сегментированным переключателем «Активные/Архив», не отдельной страницей.

| Поле | Тип | Null | Примечание |
|------|-----|------|-----------|
| `id` | uuid | not null | PK, `gen_random_uuid()` |
| `project` | text | **not null** | Свободный текст, тот же справочник `candidate_list_options` (`list_type = project`), что у кандидатов/потребности. До `20260731120000_unify_project_free_text.sql` было enum `candidate_project` |
| `city` | text | **not null** | Подсказки — `candidate_list_options` (`city`) |
| `position` | text | nullable | Специализация/должность объекта. **Тот же справочник**, что `candidates.position`/`staffing_demand.position` (`candidate_list_options`, `list_type = position`) — намеренно назван `position`, а не `specialization`, чтобы не плодить второе имя одного понятия |
| `full_address` | text | **not null** | |
| `metro` / `district` | text | nullable | Без FK; варианты фильтра в UI строятся из уже загруженных данных, отдельного справочника нет |
| `latitude` / `longitude` | numeric | nullable | Раздельные числовые поля (не одна строка), чтобы карта/маршруты/поиск ближайших объектов не требовали миграции |
| `object_type` | text | **not null** | `default 'other'`; `check in (darkstore, shop, warehouse, pvz, restaurant, production, office, other)` |
| `required_count` / `staffed_count` / `planned_start_count` / `in_progress_count` | integer | **not null** | `default 0`, `check (>= 0)`. Требуется / Есть сотрудников / План выхода / В работе |
| `status` | text | **not null** | `default 'unrestricted'`; `check in (stop, reserve, hiring_standby, any_candidate, unrestricted)` |
| `priority` | smallint | **not null** | `default 3`; `check between 1 and 5` (5 = критический … 1 = минимальный) |
| `schedule_type` | text | nullable | `check in ('2/2','3/3','5/2','6/1','7/0','flexible','parttime')`. **Ручное** поле координатора: импорт заполняет его только пустым и никогда не перезаписывает |
| `schedule_types` | text[] | **not null** | `default '{}'`; `check (schedule_types <@ array[...])` — те же семь значений (миграция `20260909100000`). Актуальные графики объекта, собранные импортом по всем его тикетам: на одном адресе у кладовщика «5/2», у сборщика «2/2», и оба верны. **Пересчитывается** каждым импортом, нашедшим хотя бы один график (не копится — график, ушедший из выгрузки, уходит и отсюда); импорт без графиков список не трогает. Живёт независимо от ручного `schedule_type` |
| `shift_type` | text | nullable | `check in ('day','night','mixed')` |
| `shift_times` | text[] | **not null** | `default '{}'`; несколько времён выхода, например `{'08:00','14:00'}` |
| `payment_type` | text | nullable | `check in ('hourly','per_shift','per_order')` |
| `payment_amount` | numeric | nullable | `check (>= 0)` |
| `coordinator_name` | text | nullable | Подсказки — `candidate_list_options` (`coordinator`) |
| `coordinator_phone` / `coordinator_telegram` | text | nullable | |
| `site_manager_name` / `site_manager_phone` | text | nullable | Свободный текст — сознательно **не** тот же справочник, что `candidates.manager` (это другая роль: руководитель физического объекта, а не рекрутинговый менеджер) |
| `coordinator_comment` | text | nullable | `check (char_length <= 4000)` |
| `lavka_aliases` | text[] | **not null** | `default '{}'`, варианты написания адреса для Яндекс Лавки |
| `features` | text[] | **not null** | `default '{}'`; слаги чекбоксов «Особенности объекта», подписи только в `addressOptions.ts` |
| `document_links` | jsonb | **not null** | `default '[]'`; массив `{id, title, url, type}` — **только внешние ссылки**, в проекте нет Supabase Storage (см. `requirements/addresses.md`). `check (addresses_document_links_valid(document_links))` — форма массива и `url` только `http`/`https` (находка H-3, миграция `20260803120000`) |
| `archived_at` | timestamptz | nullable | NULL = активен; заполнено = архивирован (soft delete) |
| `created_at` / `updated_at` | timestamptz | not null | `default now()`, поддерживаются триггером `set_addresses_audit_fields()` |
| `created_by` / `updated_by` | uuid | nullable | `references portal_users(id) on delete set null` — **первый случай FK из таблицы данных на `portal_users`**; проставляется тем же триггером из `auth.uid()` |
| `created_by_login` / `updated_by_login` | text | nullable | Текстовый снимок логина на момент записи (как `portal_audit_log.actor_login`) — `portal_users` закрыта RLS, `join` из клиента не сработает |
| `source` | text | **not null** | `default 'manual'`, `check in ('manual','excel')` — заведена руками или создана импортом потребности (миграция `20260807100000`) |
| `import_id` | uuid | nullable | `references staffing_demand_imports(id) on delete set null` — каким импортом создана карточка; NULL у ручных. Нужен для «Отменить импорт» |

**Индексы:** по `project`, `city`, `position`, `status`, `priority`,
`object_type`, `district`, `metro`, `archived_at`, `import_id`; GIN trigram по
`full_address` для поиска (расширение `pg_trgm` уже включено миграцией
`candidates`).

**Уникального индекса по (project, city, full_address, position) нет
намеренно** — в таблице могут быть заведённые вручную дубликаты, constraint
не накатился бы на боевые данные. Импорт сопоставляет строки файла с
существующими карточками в приложении (`src/lib/imports/addressPlan.ts`),
см. `requirements/addresses.md`.

**Триггер:** `trg_addresses_set_audit_fields` — своя функция
`set_addresses_audit_fields()` (`security definer`, читает `portal_users` по
`auth.uid()` для снимка логина), а не переиспользование
`set_candidates_updated_at()`: ей дополнительно нужно проставлять
`created_by`/`updated_by`(`_login`).

**Дефицит, % укомплектованности, «незакрытая потребность» — не колонки.**
Считаются в TS из `required_count`/`staffed_count` (`addressMetrics.ts`):
`Дефицит = Требуется − Есть`; при `Требуется = 0` укомплектованность — явно
`100%` (осознанное исключение из общего правила «пусто/0 → 0%» для этого
раздела).

**Известное ограничение:** полноценная история изменений по каждому полю (с
триггерами аудита, как у `staffing_demand_history`) в этой версии **не
сделана** — только снимок «кто/когда создал/изменил» в самой строке
(`created_by*`/`updated_by*` выше). Следующая задача.

### `public.rate_cards`

Блок условий раздела «Ставки»: проект + город + юр. лицо. Зарплатные
проекты, бонусы, акции, надбавки, условия оформления, менеджер, работа
офиса — хранятся **один раз на блок** и общие для всех его ставок
(`public.rates`). Структура снята с рабочей таблицы «ВКР Потребность.xlsx»,
где эти же условия заданы объединёнными ячейками на группу строк.

| Поле | Тип | Null | Примечание |
|------|-----|------|-----------|
| `id` | uuid | not null | PK, `gen_random_uuid()` |
| `project` | text | **not null** | Свободный текст, подсказки — `candidate_list_options` (`list_type = project`) — тот же общий список, что с `20260731120000_unify_project_free_text.sql` использует и `candidates`/`staffing_demand`/`addresses` |
| `city` | text | **not null** | Подсказки — `candidate_list_options` (`city`), тот же справочник, что у остальных разделов |
| `legal_entity` | text | **not null** | `default ''`; пустая строка = не указано. Не NULL, потому что поле входит в `unique (project, city, legal_entity)`, а NULL с NULL в уникальном индексе не конфликтует |
| `payroll_banks` | text[] | **not null** | `default '{}'`; слаги банков зарплатного проекта, подписи только в `rateOptions.ts` |
| `bonuses` / `promotions` / `surcharges` / `hiring_conditions` / `notes` | text | nullable | `check (char_length <= 4000)` на каждом |
| `manager` | text | nullable | Подсказки — `candidate_list_options` (`manager`) |
| `office_status` | text | **not null** | `default 'unknown'`; `check in ('working','not_working','unknown')` |
| `created_at` / `updated_at` | timestamptz | not null | `default now()`, поддерживаются триггером `set_rates_audit_fields()` |
| `created_by` / `updated_by` | uuid | nullable | `references portal_users(id) on delete set null` |
| `created_by_login` / `updated_by_login` | text | nullable | Текстовый снимок логина на момент записи — `portal_users` закрыта RLS, `join` из клиента не сработает |

**Ограничение:** `unique (project, city, legal_entity)`. **Индексы:** по
`project`, `city`, `legal_entity`, `manager`, `office_status`.

**Триггер:** `trg_rate_cards_set_audit_fields` — своя функция
`set_rates_audit_fields()` (`security definer`, та же логика, что
`set_addresses_audit_fields()`), общая с `public.rates`.

### `public.rates`

К тарифу добавлены `shifts_per_week numeric`, `shifts_per_month integer` и
`bonus_per_month numeric`. Первые два поля независимо заменяют оценку по
графику, третье учитывается в [доходе за месяц](../requirements/rates.md).

Строка тарифа раздела «Ставки»: должность внутри блока `public.rate_cards`.
Связь — настоящий внешний ключ с каскадом (`rate_card_id ... on delete
cascade`), а не естественный ключ без FK, как у `staffing_demand_rows`:
переименование города в блоке не должно отцеплять от него строки, а
удаление блока не должно оставлять сирот.

| Поле | Тип | Null | Примечание |
|------|-----|------|-----------|
| `id` | uuid | not null | PK, `gen_random_uuid()` |
| `rate_card_id` | uuid | **not null** | FK → `rate_cards(id)`, **`on delete cascade`** |
| `position` | text | **not null** | Свободный текст, подсказки — `candidate_list_options` (`position`), тот же справочник, что у «Потребности»/«Кандидатов»/«Адресов» |
| `unit` | text | **not null** | `default 'hour'`; `check in ('hour','hour_order','hour_item','order','stop','shift','day','route')` |
| `rate_hour` / `rate_hour_priority` | numeric | nullable | `check (>= 0)`. Основная/приоритетная ставки за час — в Excel это одна колонка вида «235/255» |
| `rate_piece` | numeric | nullable | `check (>= 0)`; ставка за единицу — что считать единицей, задаёт `unit` |
| `pieces_per_shift` | numeric | nullable | `check (>= 0)`; единиц за смену |
| `rate_shift` | numeric | nullable | `check (>= 0)`; фиксированная оплата за смену/сутки/маршрут |
| `shift_hours` | numeric | **not null** | `default 12`; `check (> 0 and <= 24)` |
| `surcharge_per_shift` | numeric | nullable | `check (>= 0)`; средняя сумма надбавок за смену — вводимое значение, не расчёт |
| `schedule` | text | nullable | `check in ('2/2','3/3','5/2','6/1','7/0','flexible','parttime')` — тот же набор значений, что `addresses.schedule_type`, но отдельное поле |
| `extras` | jsonb | **not null** | `default '[]'`; массив `{id, label, value}` — показатели, специфичные для отдельных клиентов (SLA-стопы, доплата за вес, топливная карта…) |
| `comment` | text | nullable | `check (char_length <= 4000)` |
| `sort_order` | integer | **not null** | `default 0`; порядок должностей внутри блока |
| `created_at` / `updated_at` | timestamptz | not null | `default now()`, поддерживаются триггером `set_rates_audit_fields()` |
| `created_by` / `updated_by` | uuid | nullable | `references portal_users(id) on delete set null` |
| `created_by_login` / `updated_by_login` | text | nullable | Как у `rate_cards` |

**Ограничение:** `unique (rate_card_id, position)`. **Индексы:** по
`rate_card_id`, `position`, `unit`; GIN trigram по `position` для поиска
(расширение `pg_trgm` уже включено миграцией `candidates`).

**Триггер:** `trg_rates_set_audit_fields` — та же функция
`set_rates_audit_fields()`, что у `rate_cards`.

**Доход за смену/неделю/месяц — не колонки.** Считаются в TS из тарифных
полей и графика (`rateMetrics.ts`): `за смену = ставка_за_час × часов +
ставка_за_единицу × единиц + фиксированная_оплата + средняя_надбавка`;
неделя/месяц — то же × среднее число смен для графика (модель усреднённая,
не воспроизводит индивидуальные множители исходной таблицы Excel — см.
`requirements/rates.md`). Для `flexible`/`parttime` неделя/месяц не
считаются вовсе (`null`, не `0`).

**Удаляется физически** (не soft-delete) — как `staffing_demand`, у
«Ставок» нет исторической ценности в устаревшем тарифе.

### `public.vacancy_projects`, `vacancy_sections`, `vacancy_fields`, `vacancy_attachments`, `vacancy_history`

**TASK-010, применение подтверждено 11 августа 2026**, см.
`migrations.md`. Корень раздела «Описание вакансии» вместе с четырьмя
дочерними таблицами — полная замена статического `src/lib/portal/vacancyData.ts`
(удалён) реальными, редактируемыми данными.

`public.vacancy_projects`:

| Поле | Тип | Null | Примечание |
|------|-----|------|-----------|
| `id` | uuid | not null | PK. Используется как ключ выбора вместо `slug` — отдельного слага нет, он был нужен только старому статическому файлу |
| `title` | text | **not null** | Название вакансии |
| `category_option_id` | uuid | nullable | FK → `candidate_list_options(id)`, `on delete set null`. **Настоящий FK**, в отличие от `project`/`city`/`position` в остальных разделах (свободный текст с подсказкой) — справочники никогда не удаляются физически, только деактивируются, поэтому FK безопасен |
| `version` | integer | not null | `default 1`. Оптимистическая блокировка — см. `portal_save_vacancy_project_tree` |
| `archived_at` | timestamptz | nullable | NULL = активна; заполнено = архивирована (soft delete, как `addresses`) |
| `created_at`/`updated_at` | timestamptz | not null | `default now()`, триггер `set_vacancy_projects_audit_fields()` |
| `created_by`/`updated_by`(`_login`) | uuid/text | nullable | Снимок «кто/когда», как у `addresses`/`rate_cards` |

Профиль/регион/период/должность в Битрикс/ссылка на описание и т.п. — **не
колонки**: обычные поля внутри системного раздела «Общая информация»
(`vacancy_sections.is_system = true`, создаётся один раз при создании
вакансии с полями-затравками из `vacancyOptions.ts`). Один механизм
редактирования и для системных, и для произвольных полей.

`public.vacancy_sections` — разделы вакансии, полностью произвольные (без
фиксированного набора/`template`/enum):

| Поле | Тип | Null | Примечание |
|------|-----|------|-----------|
| `id` | uuid | not null | PK |
| `vacancy_project_id` | uuid | **not null** | FK → `vacancy_projects(id)`, `on delete cascade` |
| `title` | text | **not null** | Название раздела — свободно редактируется, даже у системного |
| `icon` | text | nullable | `IconName` по выбору автора раздела — косметика, ни на что не влияет |
| `is_system` | boolean | not null | `default false`. `true` только у автосозданной «Общая информация» — единственный функциональный флаг: такой раздел нельзя удалить/увести с первого места (проверяется в `portal_save_vacancy_project_tree`, не CHECK-ограничением) |
| `sort_order` | integer | not null | `default 0`, ручной порядок (↑/↓ в редакторе — drag-and-drop в проекте нет) |
| `archived_at` | timestamptz | nullable | Архив **одного раздела**, независимо от архива всей вакансии |
| `created_at`/`updated_at` | timestamptz | not null | `default now()`, триггер `set_candidates_updated_at()` (переиспользован) |

`public.vacancy_fields` — пары «подпись → значение» внутри раздела:

| Поле | Тип | Null | Примечание |
|------|-----|------|-----------|
| `id` | uuid | not null | PK |
| `section_id` | uuid | **not null** | FK → `vacancy_sections(id)`, `on delete cascade` |
| `label`/`value` | text | not null | `default ''` у обоих |
| `field_type` | text | not null | `default 'text'`; `check in ('text','textarea','rich_text','link','number','date','checkbox','select')` — набор с заделом на будущее, редакторы построены для всех, кроме `select` (нужен отдельный источник вариантов) |
| `sort_order` | integer | not null | `default 0`, ручной порядок |
| `created_at`/`updated_at` | timestamptz | not null | `default now()`, триггер `set_candidates_updated_at()` |

`public.vacancy_attachments` — внешние ссылки (PDF/Google Docs/видео/ссылка;
Supabase Storage в проекте нет):

| Поле | Тип | Null | Примечание |
|------|-----|------|-----------|
| `id` | uuid | not null | PK |
| `vacancy_project_id` | uuid | **not null** | FK → `vacancy_projects(id)`, `on delete cascade` |
| `section_id` | uuid | nullable | FK → `vacancy_sections(id)`, `on delete set null` — вложение можно привязать к разделу (показывается в его карточке) или оставить общим (`null`, общий блок «Вложения»); при удалении раздела вложение **не удаляется**, откатывается к общим |
| `title` | text | not null | |
| `url` | text | not null | `check (url ~ '^https?://')` |
| `type` | text | not null | `default 'link'`; `check in ('pdf','google_doc','video','link')` |
| `sort_order` | integer | not null | `default 0` |
| `created_at` | timestamptz | not null | `default now()` |

`public.vacancy_history` — аудит на уровне поля/раздела/вложения/проекта,
пишется только `SECURITY DEFINER`-триггерами (`log_vacancy_*_change`),
хранит `to_jsonb(old)`/`to_jsonb(new)` целиком (проще и надёжнее
построчного диффа на четырёх разных по форме таблицах-источниках), не
построчный diff-viewer — только «кто/когда/что» на карточку «История»:

| Поле | Тип | Null | Примечание |
|------|-----|------|-----------|
| `id` | uuid | not null | PK |
| `vacancy_project_id` | uuid | **not null** | FK → `vacancy_projects(id)`, `on delete cascade` — в отличие от `staffing_demand_history`, здесь безопасно: вакансия никогда не удаляется физически, только архивируется |
| `entity_type` | text | not null | `check in ('project','section','field','attachment')` |
| `entity_id` | uuid | not null | Без FK — переживает удаление строки-источника |
| `action` | text | not null | `check in ('insert','update','delete')` |
| `old_data`/`new_data` | jsonb | nullable | Снимок всей строки |
| `changed_by`(`_login`) | uuid/text | nullable | Как у `addresses`/`rate_cards` |
| `changed_at` | timestamptz | not null | `default now()` |

**Атомарность записи через RPC, не последовательные запросы.** В отличие от
`rate_cards`/`rates` (клиент делает несколько отдельных вызовов подряд),
сохранение всего дерева вакансии идёт через одну `SECURITY DEFINER`-функцию
`public.portal_save_vacancy_project_tree(project_id, expected_version,
payload)` — одна транзакция на insert/update/delete всех
разделов/полей/вложений сразу, с проверкой `version` (оптимистическая
блокировка: конфликт, если кто-то другой уже сохранил вакансию раньше) и
прав (`portal_can_edit_section('vacancies')`) внутри самой
функции. `public.portal_duplicate_vacancy_project(project_id)` копирует
дерево целиком тем же способом. `public.search_vacancy_projects(query)` —
substring-поиск id вакансий по названию проекта/раздела/подписи или
значения поля (без ранжирования по релевантности).

### `public.quality_checklists`, `quality_checklist_groups`, `quality_checklist_items`

Шаблоны раздела «Контроль качества» (TASK-013): чек-лист звонка по проекту
(`kind = call`) или проверка самоотказа (`kind = refusal`). Три уровня —
шаблон → блок → пункт, оба вложенных с `on delete cascade`.

**`quality_checklists`:** `title`, `kind` (text + CHECK: `call`/`refusal`),
`project` (nullable — NULL означает общий шаблон вида, применяемый когда у
проекта нет своего), `version`, `archived_at`, снимок аудита
`created_by*`/`updated_by*`. Частичные уникальные индексы активных шаблонов
учитывают `department`, `kind`, `template_variant` и, у проектных шаблонов,
`project`. `source_spec` (jsonb) описывает исходную шкалу. У пункта есть
`source_rule`. Общий шаблон прослушек не подставляется в тайную проверку
другого проекта.

**`quality_checklist_groups`:** `title`, `sort_order`, `counts_in_total`
(false у блока «Возражения» — воспроизводит формулу исходного Excel, где
итог считается как среднее по остальным блокам), `archived_at`,
`unique (checklist_id, title)`.

**`quality_checklist_items`:** `title`, `scale` (text + CHECK: `0-1-2` /
`0-2` / `yes_no`), `weight`, `allow_na`, `is_critical`, `sort_order`,
`archived_at`. `yes_no` — пункт-переключатель: баллов не даёт, при ответе
«Нет» выключает свой блок. CHECK запрещает критический переключатель.

**Триггеры:** `set_quality_checklists_audit_fields` (кто/когда),
`bump_quality_checklist_version` на блоках и пунктах — любая правка состава
поднимает версию шаблона.

### `public.quality_reviews`, `quality_review_scores`

Заполненные проверки и ответы по пунктам.

| Поле `quality_reviews` | Тип | Null | Примечание |
|------|-----|------|-----------|
| `checklist_id` | uuid | **not null** | FK на шаблон, `on delete restrict` — история не уносится вместе с шаблоном |
| `checklist_version` | integer | **not null** | Версия шаблона на момент заполнения; при правке проверки не переписывается |
| `kind` | text | **not null** | CHECK `call`/`refusal` |
| `department` | text | — | Направление проверки. Связано с реестром сотрудников и шаблоном |
| `review_number` | text | nullable | Номер проверки у менеджеров и координаторов |
| `manager_details` | jsonb | — | Данные тайной проверки и метрики первоисточника |
| `quality_employee_id` | uuid | — | Составной FK с `department` на `quality_employees` |
| `crm_lead_id` | bigint | nullable | Номер лида. **Не уникален**: повторная проверка законна, интерфейс лишь предупреждает |
| `project` | text | **not null** | Свободный текст, справочник `candidate_list_options` (`list_type = project`) |
| `employee_name` | text | **not null** | Проверяемый сотрудник. Текст, а не FK: учётки в портале у большинства сотрудников КЦ нет |
| `employee_user_id` | uuid | nullable | Необязательная привязка к `portal_users` |
| `reviewer_name` | text | **not null** | Проверяющий отдельным полем: при импорте истории строки создаёт скрипт, а проверяющий в файле свой |
| `review_date` / `call_date` | date | not null / nullable | Дата проверки (по умолчанию сегодня) и дата звонка |
| `call_type` | text | nullable | CHECK `incoming`/`outgoing`/`no_answer` |
| `position`, `city`, `objection`, `crm_comment`, `handling_speed`, `outbound_calls`, `is_target`, `violation`, `recommendations` | — | nullable | Переносятся из CRM руками; у самоотказов заполнена одна часть, у чек-листов другая |
| `is_case`, `case_comment` | boolean / text | not null / nullable | «Кейс в аудиотеку» — вкладка «Аудиотека» это фильтр по флагу |
| `status` | text | **not null** | CHECK `draft`/`completed`; черновики не идут в сводки |
| `total_score` | numeric(5,2) | nullable | Итог. NULL — «считать было не из чего», это **не** ноль |
| `group_scores` | jsonb | **not null** | Снимок процентов по блокам: `{"<group_id>": 85.71 \| null}` |
| `has_critical` | boolean | **not null** | Был ноль по критическому пункту — итог обнулён |
| `import_id` | uuid | nullable | Пакет импорта истории; откат = удаление по этому полю |
| `version` | integer | **not null** | Оптимистическая блокировка (B3): клиент возвращает версию при сохранении, несовпадение отвергается |
| `archived_at` | timestamptz | nullable | Проверка убрана из работы и из отчётности (B1). Все агрегаты и реестр по умолчанию учитывают только `archived_at is null` |

**`quality_review_scores`:** `pk (review_id, item_id)`, `value` smallint
(0/1/2; у переключателя 1 = «Да»), `is_na`, `note`, плюс **снимок на момент
сохранения** — `item_title`, `group_id`, `group_title`, `group_sort_order`,
`item_sort_order` (все not null с `20260820130000`). Снимок нужен, чтобы
карточка рисовала проверку такой, какой её заполняли: правка шаблона не
должна менять ни прошлую оценку, ни её обоснование. До него карточка
обходила текущее дерево шаблона, и архивный пункт пропадал из старых
проверок вместе с ответом, а переименованный менял смысл выставленного
балла. FK на пункт — `on delete restrict`. CHECK запрещает «н/д» с
проставленным баллом.
Нормализованная таблица, а не jsonb в проверке: отчёт «какой пункт чаще
всего проваливают» должен быть обычным `group by`.

**Индексы:** `(review_date desc)`, `(project, review_date desc)`,
`(employee_name, review_date desc)`, `(crm_lead_id)`, `(checklist_id)`,
частичные по `is_case` и `import_id`, плюс `(item_id)` у ответов.

**Денормализация намеренная:** `total_score`/`group_scores` хранятся, а не
выводятся. Правка шаблона не должна менять уже полученную оценку, а реестр
на тысячи строк — пересобирать проценты на каждый запрос. Считает их
`portal_save_quality_review`, см. [ADR-006](../architecture/decisions/ADR-006-quality-score.md).

#### Тайные проверки ОРП

`quality_reviews.review_number` может заменять CRM-лид у координаторов и менеджеров. `manager_details` сохраняет общие поля тайной проверки обоих отделов; `group_scores` — нормализованные проценты, `manager_details.metrics` — диагностические показатели оригинала. `source_rule` в ответах является снимком критерия и его баллов.

### `public.quality_employees`

Реестр проверяемых сотрудников. `id`, `department`, `full_name`, `name_key`.
Связь проверки по паре `quality_employee_id, department` не позволяет
подставить сотрудника чужого направления. Учётка портала остаётся отдельной.

### `public.knowledge_materials`

`id` (uuid), `title`, `category`, `project`, `body`, `source_url`, `source_note`,
`archived`, `created_at` и `updated_at`. `project_option_id` ссылается на
`candidate_list_options.id` с `on delete set null`. `knowledge_catalog` отдаёт
метаданные отдельно от тела. `body` — текст, включая сериализованные разделы
TipTap. Корзина отличается от архива служебным префиксом `source_note`.

### `public.staff_directory` и `public.staff_schedule_months`

`staff_directory` хранит `employee_key`, `full_name`, `telegram`, `phone`,
`email`, `projects text[]` и `updated_at`. Вторая таблица имеет PK `month date`.
`roster` и `operations_roster` — отдельные составы в JSONB. `source_metrics`
и `source_url` описывают источник. `recruiter_quota`, `manager_quota` и
`reserve` задают нормы. Обновление сверяет `updated_at`.

### `public.project_contracts`

`id uuid` — PK повторного запроса. `project`, `template_label`, `party_name`,
`signed_on date` и `created_at` используются в реестре. `created_by` ссылается
на `portal_users.id`. `document_base64` — готовый DOCX в текстовом виде,
от 1 до 4 194 304 символов после кодирования. Удаление физическое.

### `public.demand_map_reports` и `public.project_demand_updates`

Первая хранит `report_id`, `project` и `gzip_base64` для сохранённых отчётов.
Интерактивная карта работает по снимкам адресов. Во второй PK — `project`,
`updated_at` — отметка изменения, `estimated` — признак оценки.
`portal_demand_updates()` выдаёт отметки независимо от фильтра дат.

### `public.visibility_groups`, `public.visibility_group_members` и `public.visibility_rules`

`visibility_groups` хранит `code`, `label` и `created_at`. Членство задаётся
парой `group_code, user_id` (PK, внешние ключи на группу и пользователя).
Правило содержит `id`, `project`, `city`, `address_id`, `group_code`, `visible`
и `created_at`. Уникальность — проект, город, адрес (для NULL в индексе
подставлен нулевой UUID) и группа. NULL задаёт городской уровень.
Сохранение областей — `save_matrix_scopes`. [Приоритеты](policies.md).

### `public.marketing_workbook_rows`

`id bigint` — PK. Уникальна тройка `source, sheet, row_number`. `label` и
`row_kind` описывают строку. `values` и `formulas` — объекты JSONB с ключами
по номеру колонки. Клиент фильтрует лист по `sheet` без отдельного выбора
`source`. [Правила расчёта](../requirements/marketing.md).

### `public.portal_login_attempts`

`id`, `ip_hash`, `login_hash`, `succeeded` и `created_at` используются для
ограничения частоты входа. Очистка — `portal_purge_login_attempts()`.
Журнал действий пользователей хранится отдельно.

### `public.portal_users`

Учётные записи портала. Создаются только через интерфейс («Настройки →
Команда и роли»), **физически не удаляются** — только деактивируются.

| Поле | Тип | Null | Примечание |
|------|-----|------|-----------|
| `id` | uuid | not null | PK, `gen_random_uuid()` |
| `full_name` | text | **not null** | `check` длины 2–120 после `btrim` |
| `login` | text | **not null** | Уникален. `check (login ~ '^[a-z0-9._+-]{1,64}(@[a-z0-9-]+(\.[a-z0-9-]+)+)?$' and char_length(login) between 3 and 100)` — короткое имя либо адрес рабочей почты; хранится только в нижнем регистре, поэтому уникального индекса по самому полю достаточно |
| `password_hash` | text | **not null** | bcrypt (`pgcrypto`: `crypt`/`gen_salt('bf', 10)`). Открытый пароль не хранится и не возвращается ни одной функцией |
| `role` | enum `portal_user_role` | **not null** | Одна из 11 ролей, см. enum ниже |
| `projects` | text[] | **not null** | Значения проектов как текст, без FK. `check (all_projects or cardinality(projects) > 0)` |
| `all_projects` | boolean | **not null** | `default false`. `true` = доступны все проекты, включая будущие; `projects` при этом игнорируется. Миграция `20260811100100` |
| `is_active` | boolean | not null | `default true`; `false` = вход запрещён |
| `created_at` | timestamptz | not null | `default now()` |
| `updated_at` | timestamptz | not null | `default now()`, триггер `set_candidates_updated_at()` |
| `last_login_at` | timestamptz | nullable | Обновляется при успешном входе |

**Индексы:** `unique (login)`, по `is_active`.

**Почему `projects` — массив текста, а не FK:** список проектов ведётся
через `candidate_list_options` (`list_type = project`) и может расширяться
независимо от учёток, из Настроек, без миграции; привязка через FK
потребовала бы отдельной таблицы проектов, которой нет.

С H-6 (`20260803140000_project_scoped_rls_policies.sql`) список проектов
участвует в фильтрации данных. Сейчас `portal_has_project(p_project)` проверяет
активность сотрудника и пропускает `head` по любому проекту. Для остальных
ролей, включая `admin`, нужен `all_projects` или точное совпадение с одним
из элементов `projects`. Отдельно проверяются права на раздел.

С фазы A новой модели доступа (`20260811100100`) у поля
появился спутник `all_projects`. Он не заменяет `projects`, а даёт третий
вариант ответа на «какие проекты видны»: перечисленные, все, или все — потому
что роль `head`. Без него чекбокс «Все проекты» пришлось бы имитировать
перечислением всех проектов руками, дописывая каждый новый.

При `all_projects = true` ограничение допускает пустой массив.
Первичная форма создания пользователя по-прежнему требует проект.

### `public.portal_section_permissions`

Матрица прав «роль → раздел → `visible`/`can_view`/`can_edit`». Источник
истины для доступа к разделам с фазы A новой модели (миграция
`20260811100000`). До неё матрица была продублирована
руками в `portal_role_sections()` и `src/lib/auth/roles.ts`.

| Поле | Тип | Null | Примечание |
|------|-----|------|-----------|
| `id` | uuid | not null | PK, `gen_random_uuid()` |
| `role` | enum `portal_user_role` | **not null** | Право выдаётся роли, не пользователю |
| `section` | text | **not null** | `check (section = any (portal_section_order()))` — 14 разделов + `users` |
| `project` | text | nullable | `NULL` = правило для всех проектов роли. Ненулевое — задел под project-specific overrides, **в первой версии не используется** |
| `visible` | boolean | **not null** | `default false`. Показывать пункт в меню. **Только UX, не механизм безопасности** |
| `can_view` | boolean | **not null** | `default false`. Открыть раздел и читать данные (`select` в политиках) |
| `can_edit` | boolean | **not null** | `default false`. Изменять данные (`insert`/`update`/`delete` в политиках) |
| `created_at` | timestamptz | not null | `default now()` |
| `updated_at` | timestamptz | not null | `default now()`, триггер `set_candidates_updated_at()` |

**Инварианты** (`check`, в базе, а не только в интерфейсе):

```sql
check (not can_view or visible)   -- can_view => visible
check (not can_edit or can_view)  -- can_edit  => can_view
```

Невозможны состояния «редактирует, но не видит» и «читает, но раздела нет
в меню». Ограничение живёт в базе, поэтому его не обойти ни ручным `UPDATE`
из SQL Editor, ни ошибкой в будущем интерфейсе.

**Индексы:** два *частичных* unique вместо одного составного —

```sql
unique (role, section)          where project is null
unique (role, section, project) where project is not null
```

Обычное `unique (role, section, project)` не подошло бы: в Postgres `NULL`
не конфликтует с `NULL`, и два «правила для всех проектов» на одну пару
прошли бы насквозь. `nulls not distinct` решает это одной строкой, но
требует PG15+; частичные индексы работают везде.

**Доступ к самой таблице:** RLS включён, **политик нет, гранты отозваны** —
та же модель, что у `portal_users`/`portal_sessions`/`portal_audit_log`.
Административные RPC `portal_admin_list_section_permissions` и
`portal_admin_set_section_permission` читают и меняют настройки.
`portal_role_permissions` передаёт действующие права через `portal_user_json`.

Изначально матрица содержала 44 строки (4 роли × 11 прав). В августе
после добавления ОКК и маркетолога было 72 (6 × 12). В декабре определены
11 ролей и 15 возможных ключей, включая `users`. Это размерность матрицы,
фактическое число заполненных строк и значения прав не проверялись.
`portal_admin_set_section_permission` обновляет существующую запись.
Для новой роли и раздела требуется начальное заполнение.

### `public.portal_sessions`

Активные сессии. В базе лежит **sha256 от токена**, а не сам токен: дамп
таблицы не даёт войти.

| Поле | Тип | Null | Примечание |
|------|-----|------|-----------|
| `id` | uuid | not null | PK. Попадает в JWT как claim `sid` |
| `user_id` | uuid | **not null** | FK → `portal_users(id)`, `on delete cascade` |
| `token_hash` | text | **not null** | Уникален. `encode(digest(token,'sha256'),'hex')` |
| `user_agent` | text | nullable | Первые 400 символов |
| `created_at` | timestamptz | not null | `default now()` |
| `last_seen_at` | timestamptz | not null | Обновляется не чаще раза в 5 минут |
| `expires_at` | timestamptz | **not null** | Скользящие 12 часов от последней активности |
| `revoked_at` | timestamptz | nullable | Заполнено = сессия закрыта (выход, деактивация, смена пароля) |

**Индексы:** `(user_id) where revoked_at is null`, по `expires_at`.

**Чего нет:** автоматической очистки истёкших сессий. Строки накапливаются;
при заметном росте понадобится плановое удаление — в бэклоге.

### `public.portal_audit_log`

Журнал действий администратора и событий входа. Пишется только
`SECURITY DEFINER`-функциями.

| Поле | Тип | Null | Примечание |
|------|-----|------|-----------|
| `id` | uuid | not null | PK |
| `action` | enum `portal_audit_action` | **not null** | 13 значений, см. ниже |
| `actor_id` | uuid | nullable | FK → `portal_users(id)`, `on delete set null` |
| `actor_login` | text | nullable | Снимок логина на момент события |
| `target_id` | uuid | nullable | FK → `portal_users(id)`, `on delete set null` |
| `target_login` | text | nullable | Снимок логина |
| `details` | jsonb | not null | `default '{}'`. **Паролей здесь не бывает** — только факт смены |
| `created_at` | timestamptz | not null | `default now()` |

**Индексы:** `(created_at desc)`, `(target_id, created_at desc)`,
частичный `(created_at desc) where action = 'login_failed'` — прежний механизм.
Текущий лимит использует `portal_login_attempts`.

**Почему логины дублируются текстом:** запись должна оставаться читаемой
после переименования или обнуления связанной учётки. Это тот же приём, что и
`staffing_demand_id` без FK в истории «Потребности».

## Enum-типы

| Enum | Значения |
|------|----------|
| `candidate_stage` | Прибыл на проект, Отработал 1 смену, Отработал 10 смен, Завершил вахту, Уволился (5) — 5-е значение с `20260808100000_add_stage_terminated.sql` |
| `candidate_list_type` | recruiter, manager, coordinator, city, position, project, legal_entity, vacancy_category, termination_reason, return_reason, qc_objection, qc_violation (12) — два последних с `20260818100000_quality_list_types.sql` (TASK-013), до них `termination_reason`/`return_reason` с `20260808100100_add_termination_list_types.sql` |
| `staffing_demand_history_action` | insert, update, delete (3) |
| `portal_user_role` | head, coordinator, manager, recruiter, okk, marketolog, admin, head_cc, head_or, lead_recruiter, lead_manager (11) |
| `portal_audit_action` | user_created, user_updated, user_role_changed, user_password_changed, user_activated, user_deactivated, login_success, login_failed, logout, section_permission_changed, user_projects_changed, quality_review_created, quality_review_updated, quality_review_archived, quality_review_restored (15) |

Роли хранятся латинскими слагами; русские подписи («Руководитель»,
«Координатор», «Менеджер», «Рекрутер», «ОКК», «Маркетолог») живут в
`src/lib/auth/roles.ts`.

Значения стадий заданы бизнесом дословно и не переименовываются. Изменение
состава enum — это миграция схемы, а не правка справочника.

**`Уволился` не считается успешным исходом** — `SUCCESSFUL_STAGES`
(`src/lib/portal/candidateOptions.ts`) явно исключает это значение, хотя оно
и стоит после «Прибыл на проект» в порядке объявления enum. Иначе кандидат,
уволенный до первой смены, попадал бы в метрику «Успешно вышли».

**`candidate_project`** (Самокат, Купер, ДонатсКофе, Яндекс Лавка, Яндекс РБ,
Газпромнефть, Евроторг, Мастер Деливери, Мастер Деливери Таксопарк, Азбука
вкуса, Бургер кинг Россия, Далли — 12 значений) в схеме ещё **определён**, но
с `20260731120000_unify_project_free_text.sql` **не используется** ни одной
колонкой: `candidates.project`, `staffing_demand.project`,
`addresses.project` переведены на свободный текст с общим управляемым
списком `candidate_list_options` (`list_type = project`) — тем же, что уже
использовали «Ставки». Тип не удалён: на него по имени ссылается
`portal_bootstrap_admin()` (см. `migrations.md`), а удаление добавило бы
риск без пользы. Список проектов теперь один на весь портал и расширяется в
Настройках без миграции.

## Архивирование и обновление

- **Кандидаты не удаляются физически** — архивируются через
  `archived_at = now()` и восстанавливаются через `archived_at = null`
  (см. `candidatesRepo.archiveCandidate` / `restoreCandidate`).
- **Справочники не удаляются физически** — деактивируются через
  `is_active = false`. `DELETE`-политика была намеренно удалена в последней
  миграции; функции hard-delete в репозитории нет.
- **Потребность (`staffing_demand`) удаляется физически** — очистка удаляет ручную строку.
- **Адреса (`addresses`) не удаляются физически** — soft-delete через
  `archived_at`, как `candidates`.
- **Ставки (`rate_cards`/`rates`) удаляются физически** — как
  `staffing_demand`, без исторической ценности в устаревшем тарифе.
  Удаление `rate_cards` каскадом удаляет и все `rates` этого блока.
- **Вакансия (`vacancy_projects`) не удаляется физически** — soft-delete
  через `archived_at`, как `addresses`. Раздел/поле/вложение внутри неё
  (`vacancy_sections`/`vacancy_fields`/`vacancy_attachments`) удаляются
  физически (реальный `DELETE` через `portal_save_vacancy_project_tree`),
  их история переживает удаление в `vacancy_history`.
- **Метаданные строки (`staffing_demand_rows`) не удаляются вовсе** —
  только `UPDATE` статуса/комментария, delete-политики нет.
- **История (`staffing_demand_history`) только пишется** — `insert`
  через `SECURITY DEFINER`-триггеры, ни `update`, ни `delete` для
  `authenticated` не разрешены; строки неизменны после записи.
- Снимки `address_demand_history` можно обновить повторным импортом за
  дату. Отмена удаляет снимки по импорту. Снимки блокируют физическое удаление адреса. Архивация карточки сама по себе историю не удаляет.

- `updated_at` в `candidates`, `staffing_demand` и `staffing_demand_rows`
  поддерживается триггером автоматически.

## Репозитории (data-слой)

- [`candidatesRepo.ts`](../../src/lib/supabase/candidatesRepo.ts): `listCandidates`,
  `createCandidate`, `updateCandidate`, `archiveCandidate`, `restoreCandidate`.
- [`candidateListOptionsRepo.ts`](../../src/lib/supabase/candidateListOptionsRepo.ts):
  `listCandidateListOptions`, `createCandidateListOption`,
  `updateCandidateListOption` (переименование / `is_active` / `sort_order`).
  Функции hard-delete нет намеренно.
- [`staffingDemandRepo.ts`](../../src/lib/supabase/staffingDemandRepo.ts):
  `listStaffingDemand` — с `20260807100300` вызывает
  `.rpc("staffing_demand_effective", { p_from, p_to })`, а не
  `.from("staffing_demand")` (см. функцию в описании таблицы выше);
  `upsertStaffingDemandCell`, `deleteStaffingDemandCell`,
  `bulkUpsertStaffingDemand` — пишут прямо в `staffing_demand`. При upsert
  ключ `onConflict` включает `project,city,position,demand_date,address`.
- [`addressDemandHistoryRepo.ts`](../../src/lib/supabase/addressDemandHistoryRepo.ts):
  `upsertAddressDemandHistory(rows)` (upsert по
  `onConflict: "address_id,demand_date"` — идемпотентный повторный импорт
  той же даты), `deleteAddressDemandHistoryByImportId(importId)` (откат
  импорта). Обе вызываются только из `src/lib/imports/`, не из UI
  «Потребности» напрямую.
- [`staffingDemandRowsRepo.ts`](../../src/lib/supabase/staffingDemandRowsRepo.ts):
  `listStaffingDemandRowsMeta`, `upsertStaffingDemandRowMeta` (принимает
  `position`, upsert по `onConflict: "project,city,position"`). Функции
  удаления нет — не требуется.
- [`staffingDemandHistoryRepo.ts`](../../src/lib/supabase/staffingDemandHistoryRepo.ts):
  `listStaffingDemandCellHistory(project, city, position, demandDate)` —
  только чтение, вызывается лениво при открытии `DemandHistoryDrawer`.
- [`portalUsersRepo.ts`](../../src/lib/supabase/portalUsersRepo.ts):
  `listPortalUsers`, `isPortalLoginAvailable`, `createPortalUser`,
  `updatePortalUser`, `setPortalUserActive`, `setPortalUserPassword`,
  `setPortalUserProjects`, `listSectionPermissions`, `setSectionPermission`,
  `listPortalAudit`. Работает не с таблицей, а с `portal_admin_*`
  функциями — сами таблицы закрыты RLS полностью. Функции удаления нет
  намеренно.
- [`addressesRepo.ts`](../../src/lib/supabase/addressesRepo.ts):
  `listActiveAddressesForProject` для импорта, `createAddress`, `updateAddress`, `archiveAddress`,
  `restoreAddress` (обёртка над `updateAddress` с `archived_at`, как
  `candidatesRepo`). Дублирование адреса — не отдельная функция репозитория,
  а логика в `PortalContext.duplicateAddressRecord`. Чтение реестра идёт
  через `AddressReads` и `portal_address_read_snapshot`.
- [`ratesRepo.ts`](../../src/lib/supabase/ratesRepo.ts): `listRateCards`,
  `listRates`, `findOrCreateRateCard` (race-safe `upsert` с
  `ignoreDuplicates` по `unique (project, city, legal_entity)`, затем
  чтение по естественному ключу), `updateRateCard`, `deleteRateCard`,
  `createRate`, `updateRate`, `deleteRate`. Удаление ставки и карточки физическое.
- [`vacancyProjectsRepo.ts`](../../src/lib/supabase/vacancyProjectsRepo.ts)
  (TASK-010): `listVacancyProjects`,
  `getVacancyProjectTree`, `createVacancyProject` (проект + системный раздел
  «Общая информация» с полями-затравками), `archiveVacancyProject`/
  `restoreVacancyProject` (прямой `update`, без RPC — дерево не трогает),
  `saveVacancyProjectTree`/`duplicateVacancyProject`/`searchVacancyProjects`
  — вызывают `portal_save_vacancy_project_tree`/`portal_duplicate_vacancy_project`/
  `search_vacancy_projects` через `supabase.rpc(...)`, а не последовательные
  REST-запросы (см. описание таблиц выше).
- [`vacancyHistoryRepo.ts`](../../src/lib/supabase/vacancyHistoryRepo.ts):
  `listVacancyProjectHistory(projectId)` — только чтение, лениво при
  открытии панели «История».

Типы: [`candidates.types.ts`](../../src/lib/supabase/candidates.types.ts),
[`candidateListOptions.types.ts`](../../src/lib/supabase/candidateListOptions.types.ts),
[`staffingDemand.types.ts`](../../src/lib/supabase/staffingDemand.types.ts),
[`staffingDemandRows.types.ts`](../../src/lib/supabase/staffingDemandRows.types.ts),
[`staffingDemandHistory.types.ts`](../../src/lib/supabase/staffingDemandHistory.types.ts),
[`addressDemandHistory.types.ts`](../../src/lib/supabase/addressDemandHistory.types.ts),
[`rates.types.ts`](../../src/lib/supabase/rates.types.ts)
— выведены из `database.types.ts` (`Row`/`Insert`/`Update`/`Enums`), кроме
поля `rates.extras` (в сгенерированном типе `Json`, приложение
переопределяет его до `{id, label, value}[]` — тот же приём, что
`addresses.document_links`).

[`portalAuth.types.ts`](../../src/lib/supabase/portalAuth.types.ts) — всё ещё
**написан руками**, хотя `20260728120000` уже применена и `portal_users`/
`portal_sessions`/`portal_audit_log`/RPC-функции `portal_*` теперь отражены в
`database.types.ts`: этот файл описывает не таблицы (они закрыты RLS
полностью), а типизированный клиент RPC (`createPortalAuthClient()`), и
сведение его к выводу из `Database` — отдельная, не входящая в TASK-005
задача (см. `docs/tasks/backlog.md`).

[`addresses.types.ts`](../../src/lib/supabase/addresses.types.ts) — миграция
`20260729130000` применена, `database.types.ts` регенерирован: `AddressRow`/
`AddressInsert`/`AddressUpdate` теперь выведены из `Database`, как у соседей
(`candidates.types.ts` и т. д.), кроме поля `document_links` — оно в
сгенерированном типе `Json` (jsonb типизируется широко), а приложение всегда
хранит там конкретную форму `{id, title, url, type}[]`, поэтому это одно
поле переопределено поверх сгенерированного. Временные `AddressesDatabase`/
`createAddressesClient()` удалены — `addressesRepo.ts` использует общий
`createClient()`.

[`vacancyProjects.types.ts`](../../src/lib/supabase/vacancyProjects.types.ts) —
выведен из `Database`, как остальные (кроме `field_type`/`type` — text+CHECK,
сужены до литеральных union на уровне приложения). Актуальность остальных таблиц проверяется отдельно, см. раздел о генерации типов ниже.

## Переменные окружения

В `.env.local` (в репозиторий не коммитятся, покрыто `.gitignore` через `.env*`):

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_JWT_PRIVATE_JWK` — серверный приватный JWK с `kid` для ES256.
  [Хранение и настройка](../DEVELOPMENT.md).

Читаются только через статический `process.env.X` в
[клиентском](../../src/lib/supabase/env.ts) и [серверном](../../src/lib/auth/env.ts) модулях (динамический `process.env[name]` не
инлайнится Turbopack в клиентский бандл). Реальные значения в документацию не
записываются. На Vercel эти же переменные заданы в настройках проекта.

## Безопасность (RLS)

Вынесено в отдельный документ — [`policies.md`](policies.md): состав политик
по таблицам, модель доступа, известные ограничения.

## Миграции

Правила изменения схемы, порядок применения и полный список миграций —
[`migrations.md`](migrations.md).

## Генерируемые файлы

- `src/lib/supabase/database.types.ts` — из `supabase gen types typescript`.

`src/lib/portal/vacancyData.ts` (был здесь как генерируемый из Excel файл)
**удалён вместе со старым статическим разделом «Описание вакансии»** —
TASK-010 перевёл раздел на реальные данные Supabase. Excel теперь только
разовый источник переноса (`scripts/import-vacancy-data.mjs`), не
постоянный генератор.

**Граница сгенерированных типов на `dcca0f4`.** `database.types.ts`
отстаёт от схемы. Для договоров используется отдельный `lib/contracts/database.ts`,
в ряде клиентов — локальные типы и приведения. В частности, проверьте
`quality_employees`, таблицы видимости, `project_demand_updates`,
`marketing_workbook_rows` и `operations_roster` при следующей регенерации.
Успех `tsc` сам по себе не подтверждает соответствие схемы.

## Обучение пользователей

Миграция 20261226120000 добавляет training_courses (текущая версия и JSON
сценария), training_progress (learner, course, version, state) и
training_departments (learner, department). Удаление учётной записи
удаляет связанный прогресс и подразделение. На таблицах включён RLS,
прямой доступ anon и authenticated закрыт. Единственная точка входа клиента —
portal_training(op text, payload jsonb). Идентификатор сотрудника для load
и save берётся из JWT. Права на чтение и редактирование проверяются
по матрице. Операции list, publish, reset и department доступны только
admin с просмотром и изменением users. Для report необходимы admin либо
head и просмотр users. См. [инструкцию](../requirements/training.md).
