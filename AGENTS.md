<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

## Портал ВКР — правила для каждой задачи

Перед правками прочитать [CLAUDE.md](CLAUDE.md), [карту](docs/README.md),
[текущие задачи](docs/tasks/current.md), [регламент](docs/DEVELOPMENT.md),
требования и README затронутых разделов. Для данных сверить схему, миграции,
политики и применимые ADR. Применять действующие правила владельца проекта.

1. До разработки определить затронутые сценарии и зависимые разделы по
   [стратегии тестирования](docs/testing/strategy.md#проверки-при-каждом-изменении).
2. После логического этапа выполнить `npm run typecheck`. В конце по порядку
   `npm test` → `npx tsc --noEmit` → `npm run lint` → `npm run build`.
   Выполнить дополнительные проверки по характеру изменения и
   [ручной чек-лист](docs/testing/checklist.md) для затронутых сценариев.
3. Провести [аудит изменений](docs/DEVELOPMENT.md#аудит-изменений).
   Сообщить о результатах, пропусках и рисках. Не выдавать непроверенное за пройденное.
   Для отдельного аудита применять [регламент аудита](docs/DEVELOPMENT.md#аудит-портала).
4. Обновить документацию в том же коммите. Push, деплой, применение миграций
   к рабочей БД и разрушительные операции требуют прямой команды владельца.
