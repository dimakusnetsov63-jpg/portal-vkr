-- Shared editor and coordinator review scoring; no historical review updates.
alter table public.quality_reviews drop constraint quality_review_identifier_required;
alter table public.quality_reviews add constraint quality_review_identifier_required check (crm_lead_id is not null or (department in ('manager','coordinator') and nullif(btrim(review_number),'') is not null));
-- Same bounded linear metric evaluation as the client; no arbitrary Excel/SQL execution.
create or replace function public.portal_quality_source_metric(p_review uuid,p_checklist uuid,p_rule jsonb,p_kind text)
returns numeric language plpgsql stable security invoker set search_path='' as $metric$
declare t jsonb; lo integer; hi integer; n integer; acc numeric:=0; part numeric; divisor numeric; answer integer;
begin
  if jsonb_typeof(p_rule->'terms') is distinct from 'array' or jsonb_array_length(p_rule->'terms')>100 then return null; end if;
  divisor:=(p_rule->>'divisor')::numeric;
  if divisor is null or divisor<=0 then return null; end if;
  for t in select value from jsonb_array_elements(p_rule->'terms') loop
    lo:=(t->>'fromRow')::integer; hi:=(t->>'toRow')::integer;
    if lo is null or hi is null or lo<1 or hi<lo or hi-lo>1000 then return null; end if;
    answer:=case t->>'answer' when 'Да' then 2 when 'Частично' then 1 when 'Нет' then 0 else -1 end;
    select count(*) into n from public.quality_checklist_items i join public.quality_checklist_groups g on g.id=i.group_id
      where g.checklist_id=p_checklist and i.archived_at is null and g.archived_at is null and (i.source_rule->>'row')::integer between lo and hi;
    if n<>hi-lo+1 then return null; end if;
    select coalesce(sum((t->>'points')::numeric),0) into part from public.quality_review_scores s
      where s.review_id=p_review and (s.source_rule->>'row')::integer between lo and hi and s.value=answer;
    acc:=acc+part;
  end loop;
  return round(acc/divisor*case when p_kind='block' then 100 else 1 end,2);
end;
$metric$;
revoke all on function public.portal_quality_source_metric(uuid,uuid,jsonb,text) from public,anon,authenticated;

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
  v_variant text := '';
  v_spec jsonb;
  v_rule jsonb;
  v_source boolean := v_department in ('manager','coordinator');
  v_maximum integer := 0;
  v_rows integer[] := '{}';
  v_source_row integer;
  v_partial numeric;
  v_existing public.quality_checklists%rowtype;
  v_group jsonb;
  v_item jsonb;
  v_group_id uuid;
  v_item_id uuid;
  v_kept_groups uuid[] := '{}';
  v_kept_items uuid[] := '{}';
  v_group_index integer := case when v_source then -1 else 0 end;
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

  if v_department not in ('recruiter','manager','coordinator') then
    raise exception 'Неизвестный отдел' using errcode='23514';
  end if;
  if p_checklist_id is not null then
    select * into v_existing from public.quality_checklists where id=p_checklist_id for update;
    if not found then raise exception 'Шаблон не найден' using errcode='P0002'; end if;
    if v_existing.project is not null and not public.portal_has_project(v_existing.project) then
      raise exception 'forbidden' using errcode='42501';
    end if;
    if v_existing.department<>v_department then raise exception 'Нельзя менять отдел шаблона' using errcode='23514'; end if;
    if p_expected_version is null or p_expected_version<>v_existing.version then raise exception 'version_conflict' using errcode='P0001'; end if;
    v_variant:=v_existing.template_variant;
  end if;
  if v_source then
    if v_kind is distinct from 'call' or v_project is null or btrim(v_project)='' then
      raise exception 'Для тайной проверки требуется конкретный проект' using errcode='23514';
    end if;
    if p_checklist_id is not null and (v_existing.source_spec is null or coalesce((v_existing.source_spec->>'historical')::boolean,false)) then
      raise exception 'Исторический шаблон недоступен для правки' using errcode='23514';
    end if;
    v_spec:=p_payload->'source_spec';
    if jsonb_typeof(v_spec) is distinct from 'object' or jsonb_typeof(v_spec->'sourceUrl') is distinct from 'string'
      or jsonb_typeof(v_spec->'metrics') is distinct from 'array' or jsonb_typeof(v_spec->'legend') is distinct from 'array'
      or jsonb_typeof(v_spec->'headers') is distinct from 'array' or jsonb_typeof(v_spec->'blockMax') is distinct from 'array'
      or coalesce((v_spec->>'historical')::boolean,false) then raise exception 'Некорректные данные шаблона' using errcode='23514'; end if;
    -- The imported coordinator metric formulas are diagnostics, not editable scoring rules.
    if v_department='coordinator' and p_checklist_id is not null then
      v_spec:=v_existing.source_spec||jsonb_build_object('legend',v_spec->'legend','blockMax',v_spec->'blockMax');
    end if;
    if p_checklist_id is null then v_variant:=gen_random_uuid()::text; end if;
  end if;
  if exists(select 1 from public.quality_checklists c where c.department=v_department and c.kind=v_kind and c.archived_at is null and c.project is not distinct from v_project and c.template_variant=v_variant and (p_checklist_id is null or c.id<>p_checklist_id)) then
    raise exception 'Для этого проекта и направления уже есть действующий шаблон' using errcode='23505';
  end if;
  if p_checklist_id is null then
    insert into public.quality_checklists(title,kind,project,department,template_variant,source_spec,created_by,created_by_login,updated_by,updated_by_login)
    values(v_title,v_kind,v_project,v_department,v_variant,v_spec,v_actor,v_actor_login,v_actor,v_actor_login) returning id into v_checklist_id;
  else
    v_checklist_id:=p_checklist_id;
    update public.quality_checklists set title=v_title,kind=v_kind,project=v_project,
      source_spec=case when v_source then v_spec else source_spec end,
      version=version+case when v_source then 1 else 0 end,
      updated_by=v_actor,updated_by_login=v_actor_login where id=v_checklist_id;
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
        case when v_source then true else coalesce((v_group ->> 'counts_in_total')::boolean, true) end,
        v_group_index
      )
      returning id into v_group_id;
    else
      v_group_id := (v_group ->> 'id')::uuid;
      update public.quality_checklist_groups
      set title = btrim(v_group ->> 'title'),
          counts_in_total = case when v_source then true else coalesce((v_group ->> 'counts_in_total')::boolean, true) end,
          sort_order = v_group_index,
          -- Возврат блока из архива: он снова в payload, значит снова нужен.
          archived_at = null
      where id = v_group_id and checklist_id = v_checklist_id;

      if not found then
        raise exception 'Блок не принадлежит шаблону' using errcode = '23503';
      end if;
    end if;

    v_kept_groups := v_kept_groups || v_group_id;
    v_item_index := case when v_source then -1 else 0 end;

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

      v_rule := null;
      if v_source then
        v_rule:=v_item->'source_rule';
        if (v_item->>'scale') not in ('0-1-2','0-2')
          or jsonb_typeof(v_rule) is distinct from 'object'
          or jsonb_typeof(v_rule->'row') is distinct from 'number'
          or jsonb_typeof(v_rule->'yesPoints') is distinct from 'number'
          or jsonb_typeof(v_rule->'partialPoints') is distinct from 'number'
          or jsonb_typeof(v_rule->'allowed') is distinct from 'array'
          or jsonb_typeof(v_rule->'criteria') is distinct from 'string' then
          raise exception 'Некорректная шкала тайной проверки' using errcode='23514';
        end if;
        v_source_row:=(v_rule->>'row')::integer;
        v_partial:=(v_rule->>'partialPoints')::numeric;
        if v_source_row=0 or v_source_row=any(v_rows) or (v_rule->>'yesPoints')::numeric is distinct from (v_item->>'weight')::numeric
          or v_partial<0 or v_partial>(v_item->>'weight')::numeric
          or (v_item->>'scale'='0-2' and (v_partial<>0 or not (v_rule->'allowed' @> '["Да","Нет"]'::jsonb) or jsonb_array_length(v_rule->'allowed')<>2))
          or (v_item->>'scale'='0-1-2' and (not (v_rule->'allowed' @> '["Да","Нет","Частично"]'::jsonb) or jsonb_array_length(v_rule->'allowed')<>3)) then
          raise exception 'Некорректные баллы или варианты ответа' using errcode='23514';
        end if;
        v_rows:=v_rows||v_source_row;
        v_maximum:=v_maximum+(v_item->>'weight')::integer;
      end if;
      if v_item ->> 'id' is null then
        insert into public.quality_checklist_items (group_id, title, scale, weight, allow_na, is_critical, sort_order, source_rule)
        values (
          v_group_id,
          btrim(v_item ->> 'title'),
          v_item ->> 'scale',
          coalesce((v_item ->> 'weight')::integer, 1),
          case when v_source then false else coalesce((v_item ->> 'allow_na')::boolean, true) end,
          case when v_source then false else coalesce((v_item ->> 'is_critical')::boolean, false) end,
          v_item_index, v_rule
        )
        returning id into v_item_id;
      else
        v_item_id := (v_item ->> 'id')::uuid;
        update public.quality_checklist_items
        set title = btrim(v_item ->> 'title'),
            scale = v_item ->> 'scale',
            weight = coalesce((v_item ->> 'weight')::integer, 1),
            allow_na = case when v_source then false else coalesce((v_item ->> 'allow_na')::boolean, true) end,
            is_critical = case when v_source then false else coalesce((v_item ->> 'is_critical')::boolean, false) end,
            source_rule = case when v_source then v_rule else source_rule end,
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

  if v_source and v_maximum<>100 then raise exception 'Максимум баллов шаблона должен быть 100' using errcode='23514'; end if;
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

CREATE OR REPLACE FUNCTION public.portal_save_quality_review(p_review_id uuid, p_payload jsonb, p_expected_version integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_review_id uuid := p_review_id;
  v_checklist_id uuid := nullif(p_payload ->> 'checklist_id', '')::uuid;
  v_checklist public.quality_checklists%rowtype;
  v_current_project text;
  v_current_version integer;
  v_before_status text;
  v_before_total numeric;
  v_before_scores jsonb := '{}'::jsonb;
  v_score_diff jsonb := '[]'::jsonb;
  v_actor uuid := public.portal_current_user_id();
  v_actor_login text;
  v_status text := coalesce(nullif(p_payload ->> 'status', ''), 'completed');
  v_reviewer text;
  v_employee text;
  v_employee_user_id uuid := nullif(p_payload ->> 'employee_user_id', '')::uuid;
  v_matches uuid[];
  v_score jsonb;
  v_item public.quality_checklist_items%rowtype;
  v_item_group public.quality_checklist_groups%rowtype;
  v_group_scores jsonb := '{}'::jsonb;
  v_total numeric;
  v_has_critical boolean := false;
  v_violation text;
  v_missing integer;
  v_details jsonb;
  v_source boolean := false;
  v_number text;
  v_manager_details jsonb;
  v_metrics jsonb;
begin
  if not public.portal_can_edit_section('quality') then
    raise exception 'Недостаточно прав для сохранения проверки качества' using errcode = '42501';
  end if;

  select * into v_checklist from public.quality_checklists where id = v_checklist_id for share;
  if not found then
    raise exception 'Шаблон проверки не найден' using errcode = 'P0002';
  end if;
  if v_checklist.archived_at is not null then
    raise exception 'Шаблон проверки заархивирован' using errcode = 'P0001';
  end if;

  if not public.portal_has_project(p_payload ->> 'project') then
    raise exception 'Нет доступа к проекту' using errcode = '42501';
  end if;

  v_source := v_checklist.department in ('manager','coordinator') and v_checklist.source_spec is not null;
  if v_source then
    if (v_checklist.department='coordinator' or nullif(p_payload->>'checklist_version','') is not null)
      and (p_payload->>'checklist_version')::integer is distinct from v_checklist.version then
      raise exception 'Шаблон изменился. Откройте проверку заново.' using errcode='23514';
    end if;
    if v_checklist.project is distinct from p_payload ->> 'project' then raise exception 'Шаблон другого проекта' using errcode='23514'; end if;
    v_number := btrim(coalesce(p_payload ->> 'review_number',''));
    if v_number = '' or length(v_number)>100 then raise exception 'Укажите номер проверки' using errcode='23514'; end if;
    v_manager_details := jsonb_build_object('evidence',coalesce(p_payload->'manager_details'->>'evidence',''),'strengths',coalesce(p_payload->'manager_details'->>'strengths',''),'weaknesses',coalesce(p_payload->'manager_details'->>'weaknesses',''),'conclusion',coalesce(p_payload->'manager_details'->>'conclusion',''),'template_title',v_checklist.title,'source_url',v_checklist.source_spec->>'sourceUrl');
    if v_status='completed' and coalesce(v_manager_details->>'evidence','') !~* 'https?://[^[:space:]]+' then raise exception 'Укажите ссылку на доказательную базу' using errcode='23514'; end if;
  end if;

  select login into v_actor_login from public.portal_users where id = v_actor;

  -- Доступ к проекту существующей строки проверяется отдельно (SEC-01).
  -- `for update` держит строку до конца транзакции — иначе между проверкой
  -- и записью её мог бы перенести кто-то ещё. Заодно снимается состояние
  -- «до» для журнала.
  if v_review_id is not null then
    select project, status, total_score, version
    into v_current_project, v_before_status, v_before_total, v_current_version
    from public.quality_reviews
    where id = v_review_id
    for update;

    if not found then
      raise exception 'Проверка не найдена' using errcode = 'P0002';
    end if;

    if exists(select 1 from public.quality_reviews r where r.id=v_review_id and r.department<>v_checklist.department) then
      raise exception 'Нельзя менять отдел существующей проверки' using errcode='23514';
    end if;
    if v_source and not exists(select 1 from public.quality_reviews r where r.id=v_review_id and r.checklist_id=v_checklist.id) then raise exception 'Нельзя менять исходный шаблон существующей проверки' using errcode='23514'; end if;
    if v_source and exists(select 1 from public.quality_reviews r where r.id=v_review_id and r.checklist_version<>v_checklist.version) then
      raise exception 'Шаблон изменился после сохранения проверки. Пересчёт прежней оценки запрещён.' using errcode='23514';
    end if;
    if not public.portal_has_project(v_current_project) then
      raise exception 'Нет доступа к проекту этой проверки' using errcode = '42501';
    end if;

    -- B3: оптимистическая блокировка. Версия обязательна именно при
    -- обновлении: сохранение без неё — это и есть тихая перезапись чужой
    -- работы, а не мелкая небрежность вызывающего.
    if p_expected_version is null then
      raise exception 'Не указана версия проверки при обновлении' using errcode = 'P0001';
    end if;

    if v_current_version is distinct from p_expected_version then
      raise exception 'version_conflict' using errcode = 'P0001';
    end if;

    select coalesce(
             jsonb_object_agg(
               s.item_id::text,
               case when s.is_na then 'н/д'
                    when s.value is null then '—'
                    else s.value::text end
             ),
             '{}'::jsonb
           )
    into v_before_scores
    from public.quality_review_scores s
    where s.review_id = v_review_id;
  end if;

  -- Нормализация имён (B4). Схлопывание пробелов внутри, не только по краям.
  v_employee := regexp_replace(btrim(coalesce(p_payload ->> 'employee_name', '')), '\s+', ' ', 'g');
  if v_employee = '' then
    raise exception 'Не указан проверяемый сотрудник' using errcode = 'P0001';
  end if;

  select coalesce(nullif(p_payload ->> 'reviewer_name', ''), u.login, 'неизвестно')
  into v_reviewer
  from public.portal_users u
  where u.id = v_actor;

  v_reviewer := regexp_replace(
    btrim(coalesce(v_reviewer, nullif(p_payload ->> 'reviewer_name', ''), 'неизвестно')),
    '\s+', ' ', 'g'
  );

  -- Автосвязка с учётной записью: только при единственном совпадении по ФИО.
  if v_employee_user_id is null then
    select array_agg(u.id) into v_matches
    from public.portal_users u
    where u.is_active
      and regexp_replace(btrim(u.full_name), '\s+', ' ', 'g') = v_employee;

    if coalesce(array_length(v_matches, 1), 0) = 1 then
      v_employee_user_id := v_matches[1];
    end if;
  end if;

  if v_review_id is null then
    insert into public.quality_reviews (
      checklist_id, checklist_version, kind, crm_lead_id, project,
      employee_name, employee_user_id, reviewer_name,
      review_date, call_date, call_type, position, city, objection,
      crm_comment, handling_speed, outbound_calls, is_target, violation,
      recommendations, is_case, case_comment, status, review_number, manager_details
    ) values (
      v_checklist.id,
      v_checklist.version,
      -- Вид проверки — всегда вид шаблона (SEC-02).
      v_checklist.kind,
      (p_payload ->> 'crm_lead_id')::bigint,
      p_payload ->> 'project',
      v_employee,
      v_employee_user_id,
      v_reviewer,
      coalesce((p_payload ->> 'review_date')::date, current_date),
      (p_payload ->> 'call_date')::date,
      nullif(p_payload ->> 'call_type', ''),
      nullif(p_payload ->> 'position', ''),
      nullif(p_payload ->> 'city', ''),
      nullif(p_payload ->> 'objection', ''),
      nullif(p_payload ->> 'crm_comment', ''),
      nullif(p_payload ->> 'handling_speed', ''),
      nullif(p_payload ->> 'outbound_calls', '')::integer,
      nullif(p_payload ->> 'is_target', '')::boolean,
      nullif(p_payload ->> 'violation', ''),
      nullif(p_payload ->> 'recommendations', ''),
      coalesce((p_payload ->> 'is_case')::boolean, false),
      nullif(p_payload ->> 'case_comment', ''),
      v_status, v_number, v_manager_details
    )
    returning id into v_review_id;
  else
    update public.quality_reviews set
      checklist_id = v_checklist.id,
      -- Версия НЕ переписывается на текущую: проверка остаётся привязанной
      -- к тому составу шаблона, по которому её заполняли изначально.
      kind = v_checklist.kind,
      crm_lead_id = (p_payload ->> 'crm_lead_id')::bigint,
      project = p_payload ->> 'project',
      employee_name = v_employee,
      employee_user_id = v_employee_user_id,
      reviewer_name = v_reviewer,
      review_date = coalesce((p_payload ->> 'review_date')::date, review_date),
      call_date = (p_payload ->> 'call_date')::date,
      call_type = nullif(p_payload ->> 'call_type', ''),
      position = nullif(p_payload ->> 'position', ''),
      city = nullif(p_payload ->> 'city', ''),
      objection = nullif(p_payload ->> 'objection', ''),
      crm_comment = nullif(p_payload ->> 'crm_comment', ''),
      handling_speed = nullif(p_payload ->> 'handling_speed', ''),
      outbound_calls = nullif(p_payload ->> 'outbound_calls', '')::integer,
      is_target = nullif(p_payload ->> 'is_target', '')::boolean,
      violation = nullif(p_payload ->> 'violation', ''),
      recommendations = nullif(p_payload ->> 'recommendations', ''),
      is_case = coalesce((p_payload ->> 'is_case')::boolean, false),
      case_comment = nullif(p_payload ->> 'case_comment', ''),
      status = v_status,
      review_number = v_number,
      manager_details = v_manager_details,
      version = version + 1
    where id = v_review_id;
  end if;

  -- Ответы переписываются целиком: снятый балл должен исчезать, а не
  -- оставаться от прошлого сохранения.
  delete from public.quality_review_scores where review_id = v_review_id;

  for v_score in select * from jsonb_array_elements(coalesce(p_payload -> 'scores', '[]'::jsonb))
  loop
    select i.* into v_item
    from public.quality_checklist_items i
    join public.quality_checklist_groups g on g.id = i.group_id
    where i.id = (v_score ->> 'item_id')::uuid
      and g.checklist_id = v_checklist.id;

    if not found then
      raise exception 'Пункт % не принадлежит шаблону проверки', v_score ->> 'item_id'
        using errcode = 'P0001';
    end if;

    if v_source and (v_item.archived_at is not null or exists(select 1 from public.quality_checklist_groups g where g.id=v_item.group_id and g.archived_at is not null) or coalesce((v_score->>'is_na')::boolean,false) or ((v_score->>'value') is not null and ((v_score->>'value')::integer not in (0,1,2) or ((v_score->>'value')::integer=1 and v_item.scale <> '0-1-2')))) then
      raise exception 'Недопустимый ответ для исходной шкалы' using errcode='23514';
    end if;

    -- Блок отдельным запросом, а не вторым получателем в том же INTO:
    -- принадлежность пункта шаблону проверяется выше, а читаемость этой
    -- строки важнее одного сэкономленного обращения к кэшу.
    select g.* into v_item_group
    from public.quality_checklist_groups g
    where g.id = v_item.group_id;

    -- Снимок формулировки и положения пункта (B2): карточка проверки
    -- должна показывать то, что спрашивали тогда, а не то, как шаблон
    -- называется сейчас.
    insert into public.quality_review_scores (
      review_id, item_id, value, is_na, note,
      item_title, group_id, group_title, group_sort_order, item_sort_order, source_rule
    )
    values (
      v_review_id,
      v_item.id,
      case when coalesce((v_score ->> 'is_na')::boolean, false) then null
           else nullif(v_score ->> 'value', '')::smallint end,
      coalesce((v_score ->> 'is_na')::boolean, false),
      nullif(v_score ->> 'note', ''),
      v_item.title,
      v_item_group.id,
      v_item_group.title,
      v_item_group.sort_order,
      v_item.sort_order, v_item.source_rule
    );
  end loop;

  -- Завершённая проверка обязана быть заполненной целиком (BUG-01).
  if v_status = 'completed' then
    select count(*) into v_missing
    from public.quality_checklist_groups g
    join public.quality_checklist_items i
      on i.group_id = g.id and i.archived_at is null
    left join public.quality_review_scores s
      on s.item_id = i.id and s.review_id = v_review_id
    where g.checklist_id = v_checklist.id
      and g.archived_at is null
      and not exists (
        select 1
        from public.quality_checklist_items gate
        join public.quality_review_scores gs
          on gs.item_id = gate.id and gs.review_id = v_review_id
        where gate.group_id = g.id
          and gate.scale = 'yes_no'
          and gs.value = 0
      )
      and (s.review_id is null or (not s.is_na and s.value is null));

    if v_missing > 0 then
      raise exception 'Проверку нельзя завершить: не заполнено пунктов — %', v_missing
        using errcode = 'P0001';
    end if;
  end if;

  -- Расчёт ---------------------------------------------------------------
  if v_source then
    if (select coalesce(sum(i.weight),0) from public.quality_checklist_items i join public.quality_checklist_groups g on g.id=i.group_id where g.checklist_id=v_checklist.id and i.archived_at is null and g.archived_at is null)<>100 then raise exception 'Максимум баллов исходного шаблона должен быть 100' using errcode='23514'; end if;
    with per_group as (
      select g.id, sum(i.weight)::numeric maximum,
        coalesce(sum(case when s.value=2 then i.weight::numeric when s.value=1 then coalesce((i.source_rule->>'partialPoints')::numeric,0) else 0 end),0) earned
      from public.quality_checklist_groups g
      join public.quality_checklist_items i on i.group_id=g.id and i.archived_at is null
      left join public.quality_review_scores s on s.item_id=i.id and s.review_id=v_review_id
      where g.checklist_id=v_checklist.id and g.archived_at is null
      group by g.id
    )
    select coalesce(jsonb_object_agg(id::text,round(100*earned/nullif(maximum,0),2)),'{}'::jsonb),round(sum(earned),2)
    into v_group_scores,v_total from per_group;
    select coalesce(jsonb_agg(jsonb_build_object('label',m->>'label','kind',m->>'kind','value',
      case when m ? 'rule' then public.portal_quality_source_metric(v_review_id,v_checklist_id,m->'rule',m->>'kind')
      when m->>'kind'='item' then coalesce((select case s.value when 2 then 1::numeric when 1 then 0.5::numeric else 0::numeric end from public.quality_review_scores s where s.review_id=v_review_id and s.source_rule->>'row'=m->>'row' limit 1),0)
      when m->>'kind'='block' then (select (v_group_scores->>g.id::text)::numeric from public.quality_checklist_groups g where g.checklist_id=v_checklist.id and g.sort_order=(m->>'block')::integer and g.archived_at is null limit 1)
      end) order by n),'[]'::jsonb)
    into v_metrics from jsonb_array_elements(v_checklist.source_spec->'metrics') with ordinality as x(m,n);
    v_manager_details:=v_manager_details||jsonb_build_object('metrics',v_metrics);
    v_has_critical:=false;
  else
  with per_group as (
    select
      g.id,
      g.counts_in_total,
      bool_or(i.scale = 'yes_no' and s.value = 0) as gate_closed,
      sum(case when i.scale <> 'yes_no' and not s.is_na and s.value is not null
               then s.value * i.weight end) as earned,
      sum(case when i.scale <> 'yes_no' and not s.is_na and s.value is not null
               then 2 * i.weight end) as maximum
    from public.quality_checklist_groups g
    join public.quality_checklist_items i on i.group_id = g.id
    join public.quality_review_scores s on s.item_id = i.id and s.review_id = v_review_id
    where g.checklist_id = v_checklist.id
    group by g.id, g.counts_in_total
  ), scored as (
    select
      id,
      counts_in_total,
      case when gate_closed or coalesce(maximum, 0) = 0
           then null
           else earned::numeric * 100 / maximum end as percent_raw
    from per_group
  )
  select
    coalesce(jsonb_object_agg(id::text, round(percent_raw, 2)), '{}'::jsonb),
    round(avg(percent_raw) filter (where counts_in_total and percent_raw is not null), 2)
  into v_group_scores, v_total
  from scored;

  select exists (
    select 1
    from public.quality_review_scores s
    join public.quality_checklist_items i on i.id = s.item_id
    where s.review_id = v_review_id
      and i.is_critical
      and s.value = 0
      and not s.is_na
  ) into v_has_critical;

  select violation into v_violation from public.quality_reviews where id = v_review_id;

  -- Обнуление итога. Две независимые причины, эффект один: ноль по
  -- критическому пункту чек-листа и зафиксированное нарушение (дезинформация,
  -- хамство, слив кандидата). Проценты блоков при этом остаются настоящими —
  -- по ним видно, что сотрудник делал хорошо, и на них строится разрез по
  -- блокам. Обнули мы и блоки — сводка за месяц просела бы от одного
  -- нарушения, а понять, где именно был провал, стало бы нельзя.
  if v_has_critical or v_violation is not null then
    v_total := 0;
  end if;

  end if;

  update public.quality_reviews
  set total_score = v_total,
      manager_details = v_manager_details,
      group_scores = v_group_scores,
      has_critical = v_has_critical
  where id = v_review_id;

  -- Журнал (C5) ------------------------------------------------------------
  if p_review_id is null then
    insert into public.portal_audit_log (action, actor_id, actor_login, details)
    values (
      'quality_review_created', v_actor, v_actor_login,
      jsonb_build_object(
        'review_id', v_review_id,
        'crm_lead_id', (p_payload ->> 'crm_lead_id')::bigint,
        'employee_name', v_employee,
        'project', p_payload ->> 'project',
        'kind', v_checklist.kind,
        'status', v_status,
        'total_score', v_total
      )
    );
  else
    -- Разница по пунктам. `full outer join` — потому что ответ мог и
    -- исчезнуть: интерфейс присылает набор целиком, и снятая отметка
    -- выглядит как отсутствие ключа, а не как новое значение.
    with before_state as (
      select key as item_id, value as val from jsonb_each_text(v_before_scores)
    ), after_state as (
      select s.item_id::text as item_id,
             case when s.is_na then 'н/д'
                  when s.value is null then '—'
                  else s.value::text end as val
      from public.quality_review_scores s
      where s.review_id = v_review_id
    ), changed as (
      select coalesce(a.item_id, b.item_id) as item_id,
             coalesce(b.val, '—') as from_val,
             coalesce(a.val, '—') as to_val
      from after_state a
      full outer join before_state b on b.item_id = a.item_id
      where coalesce(b.val, '—') is distinct from coalesce(a.val, '—')
    )
    select coalesce(
             jsonb_agg(
               jsonb_build_object('item', coalesce(snap.item_title, i.title, c.item_id), 'from', c.from_val, 'to', c.to_val)
               order by coalesce(snap.group_sort_order, g.sort_order), coalesce(snap.item_sort_order, i.sort_order)
             ),
             '[]'::jsonb
           )
    into v_score_diff
    from changed c
    left join public.quality_review_scores snap
      on snap.review_id = v_review_id and snap.item_id = c.item_id::uuid
    left join public.quality_checklist_items i on i.id = c.item_id::uuid
    left join public.quality_checklist_groups g on g.id = i.group_id;

    insert into public.portal_audit_log (action, actor_id, actor_login, details)
    values (
      'quality_review_updated', v_actor, v_actor_login,
      jsonb_build_object(
        'review_id', v_review_id,
        'crm_lead_id', (p_payload ->> 'crm_lead_id')::bigint,
        'employee_name', v_employee,
        'project', p_payload ->> 'project',
        'scores', v_score_diff
      )
      -- Статус и итог попадают в запись только если менялись: иначе журнал
      -- заполнится строками «было 75, стало 75».
      || case when v_before_status is distinct from v_status
              then jsonb_build_object('status', jsonb_build_object('from', v_before_status, 'to', v_status))
              else '{}'::jsonb end
      || case when v_before_total is distinct from v_total
              then jsonb_build_object('total_score', jsonb_build_object('from', v_before_total, 'to', v_total))
              else '{}'::jsonb end
    );
  end if;

  return jsonb_build_object(
    'id', v_review_id,
    'total_score', v_total,
    'group_scores', v_group_scores,
    'has_critical', v_has_critical,
    'employee_name', v_employee,
    'employee_user_id', v_employee_user_id,
    'version', (select version from public.quality_reviews where id = v_review_id)
  );
end;
$function$
;
