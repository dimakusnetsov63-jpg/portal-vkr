-- SEC-3: проверка модели прав. Падает с исключением при любом отклонении.
--
-- Запускается в CI после применения миграций:
--   npx supabase db query --local -f scripts/verify-grants.sql
--
-- Смысл проверки — не в том, что права «примерно правильные», а в том, что
-- они выданы **миграциями**, а не платформой. Пока эфемерная база получала
-- права от auto_expose_new_tables, RLS-тесты могли зеленеть по неверной
-- причине: отказ из-за отсутствия гранта неотличим от отказа RLS (оба —
-- 403/42501). Убрав автовыдачу, мы обязаны доказать, что ничего не забыто.
--
-- Безопасен для боевой базы: только чтение системных каталогов.
--
-- Строгость по ролям различается сознательно:
--   anon           — ничего и нигде. Проверяется точно.
--   authenticated  — ровно ожидаемый набор, ни больше ни меньше. Точно.
--   service_role   — доверенная служебная роль; проверяется, что нужный
--                    минимум есть. Шире (как в бою, где платформа выдала
--                    полный набор) — не ошибка.

do $$
declare
  v_expected constant jsonb := jsonb_build_object(
    'staffing_demand_history', 'SELECT',
    'vacancy_history',         'SELECT',
    -- Проверки качества: только чтение. Пишет их
    -- portal_save_quality_review (SECURITY DEFINER) — прямая запись
    -- позволила бы прислать любой total_score мимо баллов (ADR-006).
    'quality_reviews',         'SELECT',
    'quality_review_scores',   'SELECT',
    -- Справочник обслуживает триггер сохранения проверки.
    'quality_employees',       '',
    -- Обучение доступно пользователям только через portal_training.
    'training_courses',        '',
    'training_progress',       '',
    'training_departments',    '',
    'addresses',               'INSERT,SELECT,UPDATE',
    'candidates',              'INSERT,SELECT,UPDATE',
    'candidate_list_options',  'INSERT,SELECT,UPDATE',
    'staffing_demand_rows',    'INSERT,SELECT,UPDATE',
    'staffing_demand_imports', 'INSERT,SELECT,UPDATE',
    'vacancy_projects',        'INSERT,SELECT,UPDATE',
    'knowledge_materials',     'INSERT,SELECT,UPDATE',
    'staff_directory',         'INSERT,SELECT,UPDATE',
    'staff_schedule_months',   'INSERT,SELECT,UPDATE',
    -- INSERT для договоров выдан на уровне полей, без created_by и created_at.
    'project_contracts',       'DELETE,SELECT',
    'demand_map_reports',      'SELECT',
    'marketing_workbook_rows', 'SELECT',
    'project_demand_updates',  'SELECT',
    'visibility_groups',       'DELETE,INSERT,SELECT,UPDATE',
    'visibility_group_members','DELETE,INSERT,SELECT,UPDATE',
    'visibility_rules',        'DELETE,INSERT,SELECT,UPDATE',
    -- Шаблон проверки архивируется, а не удаляется — на него ссылаются
    -- заполненные проверки; у блоков и пунктов delete есть.
    'quality_checklists',      'INSERT,SELECT,UPDATE',
    'address_demand_history',  'DELETE,INSERT,SELECT,UPDATE',
    'project_import_configs',  'DELETE,INSERT,SELECT,UPDATE',
    'quality_checklist_groups','DELETE,INSERT,SELECT,UPDATE',
    'quality_checklist_items', 'DELETE,INSERT,SELECT,UPDATE',
    'rate_cards',              'DELETE,INSERT,SELECT,UPDATE',
    'rates',                   'DELETE,INSERT,SELECT,UPDATE',
    'staffing_demand',         'DELETE,INSERT,SELECT,UPDATE',
    'vacancy_attachments',     'DELETE,INSERT,SELECT,UPDATE',
    'vacancy_fields',          'DELETE,INSERT,SELECT,UPDATE',
    'vacancy_sections',        'DELETE,INSERT,SELECT,UPDATE'
  );
  v_service_minimum constant jsonb := jsonb_build_object(
    'quality_employees', 'INSERT,SELECT,UPDATE'
  );
  v_problem text;
  v_problems text[] := array[]::text[];
  v_count integer;
begin
  -- 1. anon не имеет прав ни на одну таблицу и ни на одну последовательность.
  for v_problem in
    select format('anon имеет %s на %s.%s', x.privilege_type, c.relkind, c.relname)
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join aclexplode(c.relacl) x on true
    join pg_roles r on r.oid = x.grantee
    where n.nspname = 'public' and c.relkind in ('r', 'S') and r.rolname = 'anon'
  loop
    v_problems := array_append(v_problems, v_problem);
  end loop;

  -- 2. authenticated не имеет прав на последовательности.
  for v_problem in
    select format('authenticated имеет %s на последовательность %s', x.privilege_type, c.relname)
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join aclexplode(c.relacl) x on true
    join pg_roles r on r.oid = x.grantee
    where n.nspname = 'public' and c.relkind = 'S' and r.rolname = 'authenticated'
  loop
    v_problems := array_append(v_problems, v_problem);
  end loop;

  -- 3. authenticated: фактический набор совпадает с ожидаемым.
  --    Ловит и лишнее (TRUNCATE, доступ к portal_*), и недостающее.
  for v_problem in
    with actual as (
      select c.relname as tbl, string_agg(distinct x.privilege_type, ',' order by x.privilege_type) as privs
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      join aclexplode(c.relacl) x on true
      join pg_roles r on r.oid = x.grantee
      where n.nspname = 'public' and c.relkind = 'r' and r.rolname = 'authenticated'
      group by c.relname
    ),
    expected as (
      select key as tbl, value as privs from jsonb_each_text(v_expected)
    )
    select format('authenticated на %s: ожидалось [%s], фактически [%s]',
                  coalesce(a.tbl, e.tbl), coalesce(e.privs, '(ничего)'), coalesce(a.privs, '(ничего)'))
    from actual a
    full outer join expected e on e.tbl = a.tbl
    where coalesce(a.privs, '') is distinct from coalesce(e.privs, '')
  loop
    v_problems := array_append(v_problems, v_problem);
  end loop;

  -- 4. service_role: обязательный набор прав для каждой таблицы.
  for v_problem in
    select format('service_role на %s: не хватает [%s]', c.relname, required.missing)
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    cross join lateral (
      select string_agg(privilege, ', ' order by privilege) as missing
      from unnest(string_to_array(coalesce(v_service_minimum ->> c.relname, 'DELETE,INSERT,SELECT,UPDATE'), ',')) as privilege
      where not exists (
        select 1 from aclexplode(c.relacl) x
        join pg_roles r on r.oid = x.grantee
        where r.rolname = 'service_role' and x.privilege_type = privilege
      )
    ) required
    where n.nspname = 'public' and c.relkind = 'r'
      and required.missing is not null
  loop
    v_problems := array_append(v_problems, v_problem);
  end loop;

  -- 5. Для каждой таблицы данных доступ authenticated задаётся явно,
  --    включая таблицы без доступа для этой роли.
  select count(*) into v_count
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r'
    and c.relname not like 'portal_%'
    and not (v_expected ? c.relname);

  if v_count > 0 then
    v_problems := array_append(
      v_problems,
      format('таблиц данных вне ожидаемого списка: %s — задайте права в миграции и опишите их в этом скрипте', v_count)
    );
  end if;

  if array_length(v_problems, 1) > 0 then
    raise exception E'Модель прав нарушена (SEC-3):\n  %', array_to_string(v_problems, E'\n  ');
  end if;

  raise notice 'SEC-3: модель прав в порядке';
end;
$$;
