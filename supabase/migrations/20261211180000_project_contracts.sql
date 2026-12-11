create or replace function public.portal_section_order()
returns text[] language sql immutable as $$
  select array['overview','demand','addresses','candidates','vacancies','contracts','rates','knowledge','staff','quality','marketing','analytics','notifications','settings','users'];
$$;

insert into public.portal_section_permissions(role,section,project,visible,can_view,can_edit) values
  ('head','contracts',null,true,true,true),
  ('coordinator','contracts',null,true,true,true),
  ('manager','contracts',null,false,false,false),
  ('recruiter','contracts',null,false,false,false),
  ('okk','contracts',null,false,false,false),
  ('marketolog','contracts',null,false,false,false)
on conflict (role,section) where project is null do nothing;

create table public.project_contracts (
  id uuid primary key,
  project text not null check (char_length(btrim(project)) between 1 and 250),
  template_label text not null,
  party_name text not null,
  signed_on date not null,
  document_base64 text not null check (char_length(document_base64) between 1 and 4194304),
  created_by uuid not null default public.portal_current_user_id() references public.portal_users(id),
  created_at timestamptz not null default now()
);

create index project_contracts_project_date_idx
  on public.project_contracts(project, created_at desc, id desc);

alter table public.project_contracts enable row level security;
revoke all on public.project_contracts from public, anon, authenticated;
grant select on public.project_contracts to authenticated;
grant select, insert, update, delete on public.project_contracts to service_role;
grant insert (id, project, template_label, party_name, signed_on, document_base64)
  on public.project_contracts to authenticated;

create policy project_contracts_read on public.project_contracts for select to authenticated
  using (public.portal_can_view_section('contracts') and public.portal_has_project(project));

create policy project_contracts_create on public.project_contracts for insert to authenticated
  with check (
    public.portal_can_edit_section('contracts') and public.portal_has_project(project) and
    created_by = public.portal_current_user_id() and exists (
      select 1 from public.candidate_list_options o
      where o.list_type = 'project' and o.value = project and o.is_active
    )
  );
