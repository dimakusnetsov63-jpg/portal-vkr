-- Isolated employee registry for manager/coordinator reviews.
create table public.quality_employees (
 id uuid primary key default gen_random_uuid(),
 department text not null check(department in ('manager','coordinator')),
 full_name text not null check(length(trim(full_name))>0),
 name_key text not null,
 unique(department,name_key),
 unique(id,department)
);
alter table public.quality_employees enable row level security;
revoke all on public.quality_employees from public,anon,authenticated,service_role;
grant select,insert,update on public.quality_employees to service_role;
create function public.quality_employee_name_key(v text) returns text language sql immutable strict set search_path='' as $f$
 select string_agg(word,' ' order by word collate "C") from regexp_split_to_table(trim(regexp_replace(replace(replace(lower(v),'ё','е'),'(', ' '),'[)[:space:]]+',' ','g')),' ') as word where word<>''
$f$;
revoke all on function public.quality_employee_name_key(text) from public,anon,authenticated;
grant execute on function public.quality_employee_name_key(text) to service_role;
alter table public.quality_reviews add column quality_employee_id uuid;
alter table public.quality_reviews add constraint quality_reviews_employee_department_fk foreign key(quality_employee_id,department) references public.quality_employees(id,department);
-- Canonicalize confirmed historical aliases before assigning IDs.
update public.quality_reviews set employee_name=case when employee_name='Эвелина Раковская' then 'Раковская Эвелина' else 'Лаврикова Татьяна (Сашко)' end
where department='manager' and employee_name in ('Эвелина Раковская','Лаврикова Татьяна','Сашко (Лаврикова) Татьяна');
insert into public.quality_employees(department,full_name,name_key)
select distinct on (department,public.quality_employee_name_key(employee_name)) department,employee_name,public.quality_employee_name_key(employee_name)
from public.quality_reviews where department in ('manager','coordinator') order by department,public.quality_employee_name_key(employee_name),employee_name;
update public.quality_reviews r set quality_employee_id=e.id from public.quality_employees e where r.department=e.department and public.quality_employee_name_key(r.employee_name)=e.name_key;
create function public.quality_resolve_employee() returns trigger language plpgsql security invoker set search_path='' as $f$
declare k text; canonical text; eid uuid;
begin
 if new.department not in ('manager','coordinator') then return new; end if;
 canonical:=btrim(regexp_replace(new.employee_name,'[[:space:]]+',' ','g'));
 k:=public.quality_employee_name_key(canonical);
 if k is null then raise exception 'Укажите ФИО сотрудника'; end if;
 if new.department='manager' and k in ('лаврикова татьяна','лаврикова сашко татьяна') then
  k:='лаврикова сашко татьяна';
  canonical:='Лаврикова Татьяна (Сашко)';
 end if;
 insert into public.quality_employees(department,full_name,name_key) values(new.department,canonical,k)
 on conflict(department,name_key) do update set name_key=excluded.name_key returning id,full_name into eid,canonical;
 new.quality_employee_id:=eid; new.employee_name:=canonical;
 return new;
end $f$;
revoke all on function public.quality_resolve_employee() from public,anon,authenticated;
grant execute on function public.quality_resolve_employee() to service_role;
create trigger quality_resolve_employee before insert or update of employee_name,department,quality_employee_id on public.quality_reviews for each row when (new.department in ('manager','coordinator')) execute function public.quality_resolve_employee();
alter table public.quality_reviews add constraint quality_employee_required check(department not in ('manager','coordinator') or quality_employee_id is not null);
create index quality_reviews_employee_id_idx on public.quality_reviews(quality_employee_id) where quality_employee_id is not null;
