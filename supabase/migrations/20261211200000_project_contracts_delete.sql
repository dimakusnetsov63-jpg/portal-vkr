grant delete on public.project_contracts to authenticated;

create policy project_contracts_delete on public.project_contracts
  for delete to authenticated
  using (public.portal_can_edit_section('contracts') and public.portal_has_project(project));
