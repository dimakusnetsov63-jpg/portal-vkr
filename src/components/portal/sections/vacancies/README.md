# Раздел «Описание вакансии»

Редактируемый справочник условий по вакансии (график, оплата, требования,
оформление, …). Реальные данные Supabase (TASK-010) — заменил статический
`src/lib/portal/vacancyData.ts` (удалён). В отличие от большинства реальных
разделов, структура вакансии не фиксирована: разделы и поля внутри неё
полностью произвольны, кроме одного системного раздела «Общая информация».

Общий контекст — [`../../../../../CLAUDE.md`](../../../../../CLAUDE.md) §6.4.
Бизнес-правила подробно — [`docs/requirements/vacancies.md`](../../../../../docs/requirements/vacancies.md).

## Состав файлов

| Файл | Назначение |
|------|-----------|
| `VacanciesSection.tsx` | Оркестратор: список слева (поиск+фильтр по категории), правая панель — `VacancyDetail` |
| `VacancyDetail.tsx` | Карточка вакансии: якорное меню, `Accordion`-разделы, черновик/сохранение (RPC), архивация/дублирование, история |
| `VacancySectionCard.tsx` | Одна карточка раздела — системная («Общая информация», без сворачивания) или обычный `AccordionItem` |
| `VacancyFieldEditor.tsx` | Одно поле — чтение (`FieldValueView`) или редактор по `field_type` (текст/textarea/rich_text с панелью форматирования/ссылка/число/дата/чекбокс) |
| `FieldValueView.tsx` | Рендер значения поля по `field_type`, разбор мини-Markdown (`renderFieldValue.ts`), подсветка поиска |
| `VacancyAttachmentsList.tsx` | Список вложений — общий (вакансия) и внутри карточки раздела |
| `VacancyHistoryPanel.tsx` | Модалка «История» — снимки изменений из `vacancy_history`, только чтение |
| `AddVacancyProjectModal.tsx` | Быстрое создание: название + категория, остальное — потом в карточке |
| `vacancyOptions.ts` | Поля-затравки «Общей информации», подсказки для «+ Добавить раздел», угадывание иконки по названию |
| `vacancyTreeDraft.ts` | Чистая: сборка черновика из дерева, переупорядочивание разделов/полей, видимость пустого раздела, совпадение с поиском |
| `renderFieldValue.ts` | Чистая: разбор мини-Markdown (`**жирный**`, `*курсив*`, списки, ссылки) в блоки/токены |
| `vacancyMarkdown.ts` | Чистая: обёртки выделения markup для панели форматирования (Ж/К/список/ссылка) |
| `index.ts` | Реэкспорт `VacanciesSection` |
| `VacancyDetail.module.css` | Стили карточки: якорное меню, поля, вложения, история, подсветка `<mark>` |
| `VacanciesSection.module.css` | Список слева (поиск, чипы категорий, карточки) |

## Поток данных

```
VacanciesSection
  → usePortal(): vacancyProjects, vacancyProjectsLoading, addVacancyProject,
                  archiveVacancyProjectRecord, restoreVacancyProjectRecord,
                  duplicateVacancyProjectRecord, selectedVacancyProjectId
  → searchVacancyProjects(query)     — глобальный поиск по всем вакансиям (RPC)
  → <VacancyDetail projectId>
       → getVacancyProjectTree(id)   — лениво, полное дерево одной вакансии
       → buildDraftFromTree(tree)    — при «Редактировать»
       → saveVacancyProjectTree(id, version, draft) — RPC, атомарно
```

Полное дерево конкретной вакансии **не хранится в `PortalContext`** — только
плоский список (`vacancyProjects`) для левой панели. `VacancyDetail` грузит
и держит дерево локально, пересоздавая его при смене `projectId`.

Типы — [`lib/supabase/vacancyProjects.types.ts`](../../../../lib/supabase/vacancyProjects.types.ts),
выведены из `database.types.ts`, кроме `field_type`/`type` вложения
(text+CHECK в БД, узкие литеральные union на уровне приложения). CRUD —
[`lib/supabase/vacancyProjectsRepo.ts`](../../../../lib/supabase/vacancyProjectsRepo.ts).
Миграции `20260805*` для вакансий подтверждены 11 августа 2026.

`VacancyRatePassport.tsx` использует `vacancyRateKey.ts` для сопоставления
названий со ставками. `VacancyScripts.tsx` открывает скрипты через общий
`ScriptWorkspace`. В каждом случае проверяется доступ к источнику.
Сопоставление проверяют `vacancyRateKey.test.ts` и `vacancyScriptModel.test.ts`.

## Бизнес-правила (сводка)

- **Разделы полностью произвольны** — редактор может
  переименовать, удалить, добавить свой, кроме системного «Общая
  информация» (не удаляется, не архивируется, всегда первый и развёрнут).
- Права задаёт `vacancies`. Для записи в БД используется
  `portal_can_edit_section('vacancies')`.

- **Пустой раздел скрыт при чтении**, виден при редактировании (чтобы было
  куда добавить первое поле). Раздел с одним полем показывается всегда.
- **Вложения** привязаны к вакансии, привязка к разделу — необязательна;
  при удалении раздела вложение не удаляется, откатывается к общим.
- **Сохранение — одна атомарная RPC-функция**
  (`portal_save_vacancy_project_tree`), не последовательные REST-запросы —
  весь diff (что добавить/изменить/удалить) применяется одной транзакцией
  на стороне базы, с проверкой `version` (оптимистическая блокировка).
- **Дублирование и поиск** тоже идут через RPC
  (`portal_duplicate_vacancy_project`/`search_vacancy_projects`), не через
  клиентскую оркестровку нескольких запросов.
- **`rich_text` — облегчённое подмножество Markdown**, не WYSIWYG.

## Безопасный порядок изменений

1. Найти затронутые файлы раздела и их использования (`PortalApp`, `index.ts`).
2. Прочитать оркестратор, чистую логику (`vacancyTreeDraft.ts`/
   `renderFieldValue.ts`), типы (`vacancyProjects.types.ts`) и миграции.
3. Логику черновика/поиска/видимости менять в `.ts`-файлах, а не в JSX.
4. Не менять форму payload'а `portal_save_vacancy_project_tree` без правки
   и SQL-функции, и `VacancyProjectTreeDraft`, и вызывающего кода.
5. После изменения — `npx tsc --noEmit`, `npm run test`, затем `lint` и
   `build`.
6. Проверить в браузере чтение, изменение и конфликт двух версий.

## Известные ограничения

См. [`docs/requirements/vacancies.md`](../../../../../docs/requirements/vacancies.md#ограничения-текущей-реализации) —
кратко: `select`-тип поля зарезервирован, но не
реализован, нет библиотеки шаблонов вакансий, нет визуального diff в
истории.
