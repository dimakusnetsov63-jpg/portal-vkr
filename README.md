# portal-vkr

Внутренний портал «ВКР — Ваш кадровый ресурс» для массового подбора персонала.

Начните с [карты документации](docs/README.md) и [правил проекта](CLAUDE.md).
[Требования](docs/requirements/overview.md) описывают рабочие процессы,
[архитектура](docs/architecture/system.md) — устройство портала.

## Стек

Next.js 16 (App Router), React 19, TypeScript, PostgreSQL и RLS в Supabase,
собственная авторизация портала, CSS Modules и Tailwind CSS 4 в оболочке.

## Начало работы

Подготовьте Node.js и `.env.local` по [инструкции разработчика](docs/DEVELOPMENT.md).
Для входа нужна выданная учётная запись. Установите зависимости из lock-файла.

```bash
npm ci
```

Запустите dev-сервер:

```bash
npm run dev
```

Откройте [http://localhost:3000](http://localhost:3000) в браузере.

## Скрипты

- `npm run dev` — запуск в режиме разработки
- `npm run build` — production-сборка
- `npm run start` — запуск production-сборки
- `npm run lint` — проверка ESLint

- `npm run typecheck` — проверка TypeScript
- `npm test` — Vitest. Для RLS есть [отдельное окружение](src/testing/rls/README.md).

## Структура проекта

```
src/
  app/                 # страницы, layout и API
  components/portal/   # оболочка и функциональные разделы
  lib/                 # доменная логика, авторизация и доступ к данным
supabase/migrations/   # версионируемые изменения схемы
docs/                  # требования, архитектура, регламенты и задачи
public/       # статические файлы
```
