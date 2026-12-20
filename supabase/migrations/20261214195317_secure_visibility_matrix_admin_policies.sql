drop policy if exists visibility_groups_admin on public.visibility_groups;
create policy visibility_groups_admin on public.visibility_groups for all using ((select public.portal_require_admin()) is not null) with check ((select public.portal_require_admin()) is not null);
drop policy if exists visibility_members_admin on public.visibility_group_members;
create policy visibility_members_admin on public.visibility_group_members for all using ((select public.portal_require_admin()) is not null) with check ((select public.portal_require_admin()) is not null);
drop policy if exists visibility_rules_admin on public.visibility_rules;
create policy visibility_rules_admin on public.visibility_rules for all using ((select public.portal_require_admin()) is not null) with check ((select public.portal_require_admin()) is not null);

revoke all on public.visibility_groups, public.visibility_group_members, public.visibility_rules
  from public, anon, authenticated;

grant select, insert, update, delete on public.visibility_groups,
  public.visibility_group_members, public.visibility_rules to authenticated, service_role;
