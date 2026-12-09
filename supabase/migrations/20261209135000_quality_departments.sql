-- Existing recruiter data stays unchanged; department is derived from the checklist, not browser input.
alter table public.quality_checklists add column department text not null default 'recruiter' check (department in ('recruiter','manager','coordinator'));
alter table public.quality_reviews add column department text not null default 'recruiter' check (department in ('recruiter','manager','coordinator'));
drop index public.quality_checklists_kind_project_key;
drop index public.quality_checklists_kind_common_key;
create unique index quality_checklists_kind_project_key on public.quality_checklists(department,kind,project) where project is not null and archived_at is null;
create unique index quality_checklists_kind_common_key on public.quality_checklists(department,kind) where project is null and archived_at is null;
create index quality_reviews_department_date_idx on public.quality_reviews(department,review_date desc);
create or replace function public.quality_preserve_checklist_department() returns trigger language plpgsql set search_path = '' as $$
begin
 if new.department is distinct from old.department then raise exception 'Нельзя менять отдел существующего шаблона' using errcode='23514'; end if;
 return new;
end; $$;
create trigger quality_preserve_checklist_department before update on public.quality_checklists for each row execute function public.quality_preserve_checklist_department();
create or replace function public.quality_derive_review_department() returns trigger language plpgsql set search_path = '' as $$
declare dept text;
begin
 select department into dept from public.quality_checklists where id=new.checklist_id;
 if dept is null then raise exception 'Шаблон не найден' using errcode='23503'; end if;
 if tg_op='UPDATE' and old.department is distinct from dept then raise exception 'Нельзя переносить проверку между отделами' using errcode='23514'; end if;
 new.department:=dept;
 return new;
end; $$;
create trigger quality_derive_review_department before insert or update of checklist_id,department on public.quality_reviews for each row execute function public.quality_derive_review_department();
revoke all on function public.quality_preserve_checklist_department() from public,anon,authenticated;
revoke all on function public.quality_derive_review_department() from public,anon,authenticated;
CREATE OR REPLACE FUNCTION public.portal_save_quality_checklist_tree(p_checklist_id uuid, p_payload jsonb, p_expected_version integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_actor uuid := public.portal_current_user_id();
  v_actor_login text;
  v_checklist_id uuid;
  v_project text := nullif(p_payload ->> 'project', '');
  v_kind text := p_payload ->> 'kind';
  v_department text := coalesce(p_payload ->> 'department','recruiter');
  v_title text := btrim(coalesce(p_payload ->> 'title', ''));
  v_existing public.quality_checklists%rowtype;
  v_group jsonb;
  v_item jsonb;
  v_group_id uuid;
  v_item_id uuid;
  v_kept_groups uuid[] := '{}';
  v_kept_items uuid[] := '{}';
  v_group_index integer := 0;
  v_item_index integer;
  v_used boolean;
begin
  if not public.portal_can_edit_section('quality') then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select login into v_actor_login from public.portal_users where id = v_actor;

  -- Уникальность названий блоков проверяется в конце транзакции, а не на
  -- каждой строке. Дерево сохраняется целиком: новые блоки вставляются
  -- раньше, чем удаляются исчезнувшие, и на полпути в шаблоне законно
  -- существуют два блока с одним названием. Без отсрочки ломались два
  -- обычных действия — поменять названия двух блоков местами и удалить
  -- блок, заведя новый с тем же именем, — причём с нечитаемым сообщением
  -- про duplicate key.
  set constraints public.quality_checklist_groups_title_key deferred;

  if v_title = '' then
    raise exception 'Название шаблона обязательно' using errcode = '23514';
  end if;

  if v_kind not in ('call', 'refusal') then
    raise exception 'Неизвестный вид проверки' using errcode = '23514';
  end if;

  -- Проектная изоляция. Общий шаблон (project is null) её не требует: он не
  -- принадлежит никакому проекту, и запрет на его правку означал бы, что
  -- править его нельзя вообще никому.
  if v_project is not null and not public.portal_has_project(v_project) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  -- Один действующий шаблон на пару «вид + проект».
  if exists (
    select 1
    from public.quality_checklists c
    where c.department = v_department and c.kind = v_kind
      and c.archived_at is null
      and c.project is not distinct from v_project
      and (p_checklist_id is null or c.id <> p_checklist_id)
  ) then
    raise exception 'Для этого вида проверки и проекта уже есть действующий шаблон. Уберите прежний в архив или правьте его.'
      using errcode = '23505';
  end if;

  if p_checklist_id is null then
    insert into public.quality_checklists (title, kind, project, department, created_by, created_by_login, updated_by, updated_by_login)
    values (v_title, v_kind, v_project, v_department, v_actor, v_actor_login, v_actor, v_actor_login)
    returning id into v_checklist_id;
  else
    -- `for update` держит строку до конца транзакции: без него две
    -- одновременные правки могли бы обе прочитать одну версию и обе пройти
    -- проверку.
    select * into v_existing from public.quality_checklists where id = p_checklist_id for update;
    if not found then
      raise exception 'Шаблон не найден' using errcode = 'P0002';
    end if;

    -- Доступ проверяется и для проекта, который у шаблона уже записан:
    -- иначе шаблон чужого проекта можно было бы «перенести» к себе, прислав
    -- свой проект в payload.
    if v_existing.project is not null and not public.portal_has_project(v_existing.project) then
      raise exception 'forbidden' using errcode = '42501';
    end if;

    if p_expected_version is null or p_expected_version <> v_existing.version then
      raise exception 'version_conflict' using errcode = 'P0001';
    end if;

    v_checklist_id := p_checklist_id;

    update public.quality_checklists
    set title = v_title,
        department = v_department,
        kind = v_kind,
        project = v_project,
        updated_by = v_actor,
        updated_by_login = v_actor_login
    where id = v_checklist_id;
  end if;

  -- Блоки и пункты ---------------------------------------------------------
  for v_group in select * from jsonb_array_elements(coalesce(p_payload -> 'groups', '[]'::jsonb))
  loop
    v_group_index := v_group_index + 1;

    if btrim(coalesce(v_group ->> 'title', '')) = '' then
      raise exception 'Название блока обязательно' using errcode = '23514';
    end if;

    if v_group ->> 'id' is null then
      insert into public.quality_checklist_groups (checklist_id, title, counts_in_total, sort_order)
      values (
        v_checklist_id,
        btrim(v_group ->> 'title'),
        coalesce((v_group ->> 'counts_in_total')::boolean, true),
        v_group_index
      )
      returning id into v_group_id;
    else
      v_group_id := (v_group ->> 'id')::uuid;
      update public.quality_checklist_groups
      set title = btrim(v_group ->> 'title'),
          counts_in_total = coalesce((v_group ->> 'counts_in_total')::boolean, true),
          sort_order = v_group_index,
          -- Возврат блока из архива: он снова в payload, значит снова нужен.
          archived_at = null
      where id = v_group_id and checklist_id = v_checklist_id;

      if not found then
        raise exception 'Блок не принадлежит шаблону' using errcode = '23503';
      end if;
    end if;

    v_kept_groups := v_kept_groups || v_group_id;
    v_item_index := 0;

    for v_item in select * from jsonb_array_elements(coalesce(v_group -> 'items', '[]'::jsonb))
    loop
      v_item_index := v_item_index + 1;

      if btrim(coalesce(v_item ->> 'title', '')) = '' then
        raise exception 'Название пункта обязательно' using errcode = '23514';
      end if;

      if (v_item ->> 'scale') not in ('0-1-2', '0-2', 'yes_no') then
        raise exception 'Неизвестная шкала пункта' using errcode = '23514';
      end if;

      if coalesce((v_item ->> 'weight')::integer, 1) < 1 then
        raise exception 'Вес пункта не может быть меньше единицы' using errcode = '23514';
      end if;

      if v_item ->> 'id' is null then
        insert into public.quality_checklist_items (group_id, title, scale, weight, allow_na, is_critical, sort_order)
        values (
          v_group_id,
          btrim(v_item ->> 'title'),
          v_item ->> 'scale',
          coalesce((v_item ->> 'weight')::integer, 1),
          coalesce((v_item ->> 'allow_na')::boolean, true),
          coalesce((v_item ->> 'is_critical')::boolean, false),
          v_item_index
        )
        returning id into v_item_id;
      else
        v_item_id := (v_item ->> 'id')::uuid;
        update public.quality_checklist_items
        set title = btrim(v_item ->> 'title'),
            scale = v_item ->> 'scale',
            weight = coalesce((v_item ->> 'weight')::integer, 1),
            allow_na = coalesce((v_item ->> 'allow_na')::boolean, true),
            is_critical = coalesce((v_item ->> 'is_critical')::boolean, false),
            sort_order = v_item_index,
            archived_at = null
        where id = v_item_id and group_id = v_group_id;

        if not found then
          raise exception 'Пункт не принадлежит блоку' using errcode = '23503';
        end if;
      end if;

      v_kept_items := v_kept_items || v_item_id;
    end loop;
  end loop;

  -- Пропавшее из payload: удалить, если никто не ссылался, иначе
  -- заархивировать. Порядок важен — сначала пункты, потом блоки.
  for v_item_id in
    select i.id
    from public.quality_checklist_items i
    join public.quality_checklist_groups g on g.id = i.group_id
    where g.checklist_id = v_checklist_id
      and not (i.id = any(v_kept_items))
  loop
    select exists (select 1 from public.quality_review_scores where item_id = v_item_id) into v_used;
    if v_used then
      update public.quality_checklist_items set archived_at = now() where id = v_item_id and archived_at is null;
    else
      delete from public.quality_checklist_items where id = v_item_id;
    end if;
  end loop;

  for v_group_id in
    select id from public.quality_checklist_groups
    where checklist_id = v_checklist_id and not (id = any(v_kept_groups))
  loop
    -- Блок с уцелевшими (архивными) пунктами удалить нельзя — на них
    -- ссылаются оценки, и внешний ключ пункта смотрит на блок.
    select exists (select 1 from public.quality_checklist_items where group_id = v_group_id) into v_used;
    if v_used then
      update public.quality_checklist_groups set archived_at = now() where id = v_group_id and archived_at is null;
    else
      delete from public.quality_checklist_groups where id = v_group_id;
    end if;
  end loop;

  return jsonb_build_object(
    'id', v_checklist_id,
    'version', (select version from public.quality_checklists where id = v_checklist_id)
  );
end;
$function$
;
CREATE OR REPLACE FUNCTION public.portal_quality_objection_stats_department(p_department text, p_from date, p_to date, p_project text DEFAULT NULL::text, p_kind text DEFAULT NULL::text)
 RETURNS TABLE(objection text, reviews_count bigint, scored_count bigint, avg_total numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select
    r.objection,
    count(*) as reviews_count,
    count(*) filter (where r.total_score is not null) as scored_count,
    round(avg(r.total_score), 2) as avg_total
  from public.quality_reviews r
  where public.portal_can_view_section('quality')
    and public.portal_has_project(r.project)
    and r.department = p_department
    and r.status = 'completed'
    and r.archived_at is null
    and r.objection is not null
    and btrim(r.objection) <> ''
    and r.review_date >= p_from
    and r.review_date <= p_to
    and (p_project is null or r.project = p_project)
    and (p_kind is null or r.kind = p_kind)
  group by r.objection
  order by count(*) desc, r.objection;
$function$
;
revoke all on function public.portal_quality_objection_stats_department(text,date,date,text,text) from public,anon,authenticated;
grant execute on function public.portal_quality_objection_stats_department(text,date,date,text,text) to authenticated,service_role;

CREATE OR REPLACE FUNCTION public.portal_quality_report_department(p_department text, p_from date, p_to date, p_project text DEFAULT NULL::text, p_kind text DEFAULT NULL::text)
 RETURNS TABLE(employee_name text, project text, reviews_count bigint, scored_count bigint, avg_total numeric, cases_count bigint, critical_count bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select
    r.employee_name,
    r.project,
    count(*) as reviews_count,
    count(*) filter (where r.total_score is not null) as scored_count,
    round(avg(r.total_score), 2) as avg_total,
    count(*) filter (where r.is_case) as cases_count,
    count(*) filter (where r.has_critical) as critical_count
  from public.quality_reviews r
  where public.portal_can_view_section('quality')
    and public.portal_has_project(r.project)
    and r.department = p_department
    and r.status = 'completed'
    and r.archived_at is null
    and r.review_date >= p_from
    and r.review_date <= p_to
    and (p_project is null or r.project = p_project)
    and (p_kind is null or r.kind = p_kind)
  group by r.employee_name, r.project
  order by r.employee_name, r.project;
$function$
;
revoke all on function public.portal_quality_report_department(text,date,date,text,text) from public,anon,authenticated;
grant execute on function public.portal_quality_report_department(text,date,date,text,text) to authenticated,service_role;

CREATE OR REPLACE FUNCTION public.portal_quality_report_by_group_department(p_department text, p_from date, p_to date, p_project text DEFAULT NULL::text, p_kind text DEFAULT NULL::text, p_employee text DEFAULT NULL::text)
 RETURNS TABLE(employee_name text, group_id uuid, group_title text, group_sort_order integer, counts_in_total boolean, reviews_count bigint, scored_count bigint, avg_percent numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select
    r.employee_name,
    g.id as group_id,
    g.title as group_title,
    g.sort_order as group_sort_order,
    g.counts_in_total,
    count(*) as reviews_count,
    count(*) filter (where entry.value <> 'null'::jsonb) as scored_count,
    round(avg(nullif(entry.value, 'null'::jsonb)::numeric), 2) as avg_percent
  from public.quality_reviews r
  cross join lateral jsonb_each(r.group_scores) as entry(key, value)
  join public.quality_checklist_groups g on g.id = entry.key::uuid
  where public.portal_can_view_section('quality')
    and public.portal_has_project(r.project)
    and r.department = p_department
    and r.status = 'completed'
    and r.archived_at is null
    and r.review_date >= p_from
    and r.review_date <= p_to
    and (p_project is null or r.project = p_project)
    and (p_kind is null or r.kind = p_kind)
    and (p_employee is null or r.employee_name = p_employee)
  group by r.employee_name, g.id, g.title, g.sort_order, g.counts_in_total
  order by r.employee_name, g.sort_order;
$function$
;
revoke all on function public.portal_quality_report_by_group_department(text,date,date,text,text,text) from public,anon,authenticated;
grant execute on function public.portal_quality_report_by_group_department(text,date,date,text,text,text) to authenticated,service_role;

CREATE OR REPLACE FUNCTION public.portal_quality_report_by_month_department(p_department text, p_from date, p_to date, p_project text DEFAULT NULL::text, p_kind text DEFAULT NULL::text)
 RETURNS TABLE(month date, kind text, reviews_count bigint, scored_count bigint, avg_total numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select
    date_trunc('month', r.review_date)::date as month,
    r.kind,
    count(*) as reviews_count,
    count(*) filter (where r.total_score is not null) as scored_count,
    round(avg(r.total_score), 2) as avg_total
  from public.quality_reviews r
  where public.portal_can_view_section('quality')
    and public.portal_has_project(r.project)
    and r.department = p_department
    and r.status = 'completed'
    and r.archived_at is null
    and r.review_date >= p_from
    and r.review_date <= p_to
    and (p_project is null or r.project = p_project)
    and (p_kind is null or r.kind = p_kind)
  group by 1, 2
  order by 1, 2;
$function$
;
revoke all on function public.portal_quality_report_by_month_department(text,date,date,text,text) from public,anon,authenticated;
grant execute on function public.portal_quality_report_by_month_department(text,date,date,text,text) to authenticated,service_role;

CREATE OR REPLACE FUNCTION public.portal_quality_score_distribution_department(p_department text, p_from date, p_to date, p_project text DEFAULT NULL::text, p_kind text DEFAULT NULL::text)
 RETURNS TABLE(bucket text, bucket_order integer, reviews_count bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with buckets as (
    select * from (values
      ('90–100%', 1, 90::numeric, 100.01::numeric),
      ('70–90%',  2, 70::numeric, 90::numeric),
      ('50–70%',  3, 50::numeric, 70::numeric),
      ('ниже 50%', 4, -0.01::numeric, 50::numeric)
    ) as t(label, ord, lo, hi)
  ), scored as (
    select r.total_score
    from public.quality_reviews r
    where public.portal_can_view_section('quality')
      and public.portal_has_project(r.project)
      and r.department = p_department
    and r.status = 'completed'
      and r.archived_at is null
      and r.total_score is not null
      and r.review_date >= p_from
      and r.review_date <= p_to
      and (p_project is null or r.project = p_project)
      and (p_kind is null or r.kind = p_kind)
  )
  select
    b.label as bucket,
    b.ord as bucket_order,
    count(s.total_score) as reviews_count
  from buckets b
  left join scored s on s.total_score >= b.lo and s.total_score < b.hi
  group by b.label, b.ord
  order by b.ord;
$function$
;
revoke all on function public.portal_quality_score_distribution_department(text,date,date,text,text) from public,anon,authenticated;
grant execute on function public.portal_quality_score_distribution_department(text,date,date,text,text) to authenticated,service_role;

-- Starter criteria derived from "Регламент по взаимодействию рекрутера и менеджера по подбору персонала".
-- Equal weights and no automatic critical criteria are provisional, pending OKK approval.
do $seed$
declare c uuid; g uuid;
begin
 insert into public.quality_checklists(title,kind,project,department) values ('МП — финальное собеседование и оформление (стартовый шаблон)','call',null,'manager') returning id into c;
 insert into public.quality_checklist_groups(checklist_id,title,counts_in_total,sort_order) values(c,'Подготовка к собеседованию',true,0) returning id into g;
 insert into public.quality_checklist_items(group_id,title,scale,weight,allow_na,is_critical,sort_order) values (g,'Изучил информацию в сделке до собеседования','0-1-2',1,true,false,0),
 (g,'Связался в мессенджере за 15 минут до начала для подтверждения времени','0-1-2',1,true,false,1),
 (g,'Проверил полноту и корректность данных сделки','0-1-2',1,true,false,2);
 insert into public.quality_checklist_groups(checklist_id,title,counts_in_total,sort_order) values(c,'Финальное собеседование',true,1) returning id into g;
 insert into public.quality_checklist_items(group_id,title,scale,weight,allow_na,is_critical,sort_order) values (g,'Провёл собеседование в назначенный срок','0-1-2',1,true,false,0),
 (g,'Уточнил вопросы кандидата и ответил на встречные вопросы','0-1-2',1,true,false,1),
 (g,'Проработал возражения кандидата','0-1-2',1,true,false,2),
 (g,'Запросил необходимые документы для договора','0-1-2',1,true,false,3);
 insert into public.quality_checklist_groups(checklist_id,title,counts_in_total,sort_order) values(c,'Оформление',true,2) returning id into g;
 insert into public.quality_checklist_items(group_id,title,scale,weight,allow_na,is_critical,sort_order) values (g,'Проверил документы перед оформлением','0-1-2',1,true,false,0),
 (g,'Заказал договор и организовал его подписание','0-1-2',1,true,false,1),
 (g,'Оформление в течение 30 минут от назначенного времени (если применимо)','0-1-2',1,true,false,2);
 insert into public.quality_checklist_groups(checklist_id,title,counts_in_total,sort_order) values(c,'CRM и обратная связь',true,3) returning id into g;
 insert into public.quality_checklist_items(group_id,title,scale,weight,allow_na,is_critical,sort_order) values (g,'Обновил статус сделки и внёс подробный комментарий','0-1-2',1,true,false,0),
 (g,'Обновил отметку в таблице собеседований по результату','0-1-2',1,true,false,1),
 (g,'Не оставил кандидата без статуса более часа','0-1-2',1,true,false,2),
 (g,'При переносе или отсутствии связи сообщил рекрутеру в течение 15 минут','0-1-2',1,true,false,3),
 (g,'Зафиксировал взаимодействия в CRM','0-1-2',1,true,false,4);
end;
$seed$;
