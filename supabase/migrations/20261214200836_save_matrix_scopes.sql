create function public.save_matrix_scopes(p_project text,p_rows jsonb) returns void language plpgsql security invoker set search_path=public as $$
declare item jsonb; aid uuid;
begin
perform public.portal_require_admin();
perform pg_advisory_xact_lock(hashtext(p_project));
for item in select value from jsonb_array_elements(p_rows) loop
aid:=(item->>'address_id')::uuid;
delete from visibility_rules where project=p_project and city=item->>'city' and address_id is not distinct from aid;
if aid is not null or not ((item->'codes') ?& array['marketing','contractors','bragin']) then
insert into visibility_rules(project,city,address_id,group_code,visible)
select p_project,item->>'city',aid,code,(item->'codes') ? code from visibility_groups where code in ('marketing','contractors','bragin');
end if;
end loop;
end $$;
