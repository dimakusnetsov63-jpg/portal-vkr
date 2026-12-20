alter table public.visibility_groups enable row level security;
alter table public.visibility_group_members enable row level security;
alter table public.visibility_rules enable row level security;
create or replace function public.portal_can_view_address(p_address_id uuid)
returns boolean language plpgsql stable security definer set search_path=public as $$
declare a public.addresses; selected boolean; has_rule boolean;
begin
 select * into a from public.addresses where id=p_address_id;
 if not found then return false; end if;
 if exists(select 1 from public.portal_users where id=public.portal_current_user_id() and role in ('admin','head')) then return true; end if;
 select r.visible into selected
 from public.visibility_rules r
 where r.project=a.project and r.city=a.city
   and (r.address_id=a.id or r.address_id is null)
   and exists(select 1 from public.visibility_group_members m where m.group_code=r.group_code and m.user_id=public.portal_current_user_id())
 order by case when r.address_id is not null then 3 else 1 end desc, r.created_at desc limit 1;
 if selected is not null then return selected; end if;
 select exists(select 1 from public.visibility_rules r where r.project=a.project and r.city=a.city and (r.address_id=a.id or r.address_id is null)) into has_rule;
 return not has_rule;
end $$;
drop policy if exists portal_select_addresses on public.addresses;
create policy portal_select_addresses on public.addresses for select using (portal_can_view_section('addresses') and portal_has_project(project) and portal_can_view_address(id));
drop policy if exists portal_select_address_demand_history on public.address_demand_history;
create policy portal_select_address_demand_history on public.address_demand_history for select using (portal_can_view_section('demand') and portal_has_project(project) and portal_can_view_address(address_id));
