-- Validate the caller's exact result, including row visibility, before reusing
-- a previously received array. All reads run in one statement snapshot.
create function public.portal_address_read_snapshot(
  p_scope text, p_day date default null, p_known text default null
) returns json
language plpgsql stable security invoker
set search_path = ''
as $$
declare
  payload json;
  fingerprint text;
begin
  case p_scope
    when 'registry' then
      select json_agg(a order by a.created_at desc, a.id) into payload
      from public.addresses a;
    when 'cities' then
      select json_agg(s order by s.project, s.city) into payload
      from (select distinct project, city from public.addresses where archived_at is null) s;
    when 'lavka' then
      with cards as materialized (
        select id, full_address, district, schedule_type, city, "position",
               source, archived_at, required_count,
               (created_at at time zone 'UTC' + interval '3 hours')::date as created_day
        from public.addresses where project = 'Яндекс Лавка'
      ), observations as (
        select h.address_id as id, h.demand_date as date, h.city, a.full_address as address,
               a.district, h."position" as job, h.required_count as count,
               a.schedule_type as schedule, h.lavka_items as items
        from public.address_demand_history h join cards a on a.id = h.address_id
        where h.project = 'Яндекс Лавка' and (p_day is null or h.demand_date = p_day)
      ), manual as (
        -- A card with any visible history is never a separate manual observation.
        select a.id, a.created_day as date, a.city, a.full_address as address,
               a.district, coalesce(a."position", '') as job, a.required_count as count,
               a.schedule_type as schedule, '[]'::jsonb as items
        from cards a
        where a.source = 'manual' and a.archived_at is null and a.required_count > 0
          and (p_day is null or a.created_day = p_day)
          and not exists (select from public.address_demand_history h where h.address_id = a.id)
      )
      select json_agg(s.item order by s.sort_day nulls last, s.id) into payload
      from (
        select row_to_json(o) as item, o.date as sort_day, o.id from observations o
        union all
        select row_to_json(m), null::date, m.id from manual m
      ) s;
    else
      raise exception 'Unsupported address scope' using errcode = '22023';
  end case;
  payload := coalesce(payload, '[]'::json);
  fingerprint := encode(sha256(convert_to(payload::text, 'UTF8')), 'hex');
  return json_build_object('version', fingerprint, 'rows',
    case when fingerprint is distinct from p_known then payload end);
end;
$$;
revoke all on function public.portal_address_read_snapshot(text,date,text) from public, anon;
grant execute on function public.portal_address_read_snapshot(text,date,text) to authenticated;
