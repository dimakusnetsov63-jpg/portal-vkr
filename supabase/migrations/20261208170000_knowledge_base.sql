create or replace function public.portal_section_order()
returns text[] language sql immutable as $$
 select array['overview','demand','addresses','candidates','vacancies','rates','knowledge','quality','marketing','analytics','notifications','settings','users'];
$$;
insert into public.portal_section_permissions(role,section,project,visible,can_view,can_edit) values
 ('head','knowledge',null,true,true,true),
 ('coordinator','knowledge',null,true,true,true),
 ('manager','knowledge',null,true,true,false),
 ('recruiter','knowledge',null,true,true,false),
 ('okk','knowledge',null,false,false,false),
 ('marketolog','knowledge',null,false,false,false)
on conflict (role,section) where project is null do nothing;

create table public.knowledge_materials (
 id uuid primary key default gen_random_uuid(),
 title text not null check (length(trim(title)) > 0),
 category text not null check (category in ('scripts','objections','messages','documents','rules','training','reference')),
 project text not null default '',
 body text not null default '',
 source_url text not null default '' check (source_url = '' or source_url ~ '^https://'),
 source_note text not null default '',
 archived boolean not null default false,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create unique index knowledge_materials_source_unique on public.knowledge_materials(source_url) where source_url <> '';
alter table public.knowledge_materials enable row level security;
revoke all on public.knowledge_materials from public,anon,authenticated;
grant select,insert,update on public.knowledge_materials to authenticated;
create policy knowledge_read on public.knowledge_materials for select to authenticated using (public.portal_can_view_section('knowledge'));
create policy knowledge_insert on public.knowledge_materials for insert to authenticated with check (public.portal_can_edit_section('knowledge'));
create policy knowledge_update on public.knowledge_materials for update to authenticated using (public.portal_can_edit_section('knowledge')) with check (public.portal_can_edit_section('knowledge'));
create trigger knowledge_updated_at before update on public.knowledge_materials for each row execute function public.set_candidates_updated_at();
