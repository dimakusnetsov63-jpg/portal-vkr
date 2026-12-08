create or replace function public.portal_section_order()
returns text[] language sql immutable as $$
 select array['overview','demand','addresses','candidates','vacancies','rates','knowledge','staff','quality','marketing','analytics','notifications','settings','users'];
$$;
insert into public.portal_section_permissions(role,section,project,visible,can_view,can_edit) values
 ('head','staff',null,true,true,true),
 ('coordinator','staff',null,true,true,true),
 ('manager','staff',null,true,true,false),
 ('recruiter','staff',null,true,true,false),
 ('okk','staff',null,false,false,false),
 ('marketolog','staff',null,false,false,false)
on conflict (role,section) where project is null do nothing;

create table public.staff_directory (
 employee_key text primary key check(length(trim(employee_key))>0),
 full_name text not null check(length(trim(full_name))>0),
 telegram text not null default '',
 phone text not null default '',
 email text not null default '',
 projects text[] not null default '{}',
 updated_at timestamptz not null default now()
);
create table public.staff_schedule_months (
 month date primary key check(extract(day from month)=1),
 roster jsonb not null default '[]' check(jsonb_typeof(roster)='array'),
 source_metrics jsonb not null default '[]' check(jsonb_typeof(source_metrics)='array'),
 source_url text not null default '',
 recruiter_quota numeric not null default 50 check(recruiter_quota>=0 and recruiter_quota<=1000),
 manager_quota numeric not null default 10 check(manager_quota>=0 and manager_quota<=1000),
 reserve numeric not null default 70 check(reserve>=0 and reserve<=10000),
 updated_at timestamptz not null default now()
);
alter table public.staff_directory enable row level security;
alter table public.staff_schedule_months enable row level security;
revoke all on public.staff_directory,public.staff_schedule_months from public,anon,authenticated;
grant select,insert,update on public.staff_directory,public.staff_schedule_months to authenticated;
grant select,insert,update,delete on public.staff_directory,public.staff_schedule_months to service_role;
create policy staff_directory_read on public.staff_directory for select to authenticated using (public.portal_can_view_section('staff'));
create policy staff_directory_insert on public.staff_directory for insert to authenticated with check (public.portal_can_edit_section('staff'));
create policy staff_directory_update on public.staff_directory for update to authenticated using (public.portal_can_edit_section('staff')) with check (public.portal_can_edit_section('staff'));
create policy staff_month_read on public.staff_schedule_months for select to authenticated using (public.portal_can_view_section('staff'));
create policy staff_month_insert on public.staff_schedule_months for insert to authenticated with check (public.portal_can_edit_section('staff'));
create policy staff_month_update on public.staff_schedule_months for update to authenticated using (public.portal_can_edit_section('staff')) with check (public.portal_can_edit_section('staff'));
create trigger staff_directory_updated_at before update on public.staff_directory for each row execute function public.set_candidates_updated_at();
create trigger staff_month_updated_at before update on public.staff_schedule_months for each row execute function public.set_candidates_updated_at();
