-- Seed the role matrix on fresh installations. Account assignments are data.
insert into public.portal_section_permissions(role, section, project, visible, can_view, can_edit)
select r.role, s.section, null, r.enabled, r.enabled, r.enabled
from (values
  ('admin'::public.portal_user_role, true),
  ('head_cc'::public.portal_user_role, false),
  ('head_or'::public.portal_user_role, false),
  ('lead_recruiter'::public.portal_user_role, false),
  ('lead_manager'::public.portal_user_role, false)
) r(role, enabled)
cross join (select distinct section from public.portal_section_permissions where project is null) s
where not exists (
  select 1 from public.portal_section_permissions p
  where p.role = r.role and p.section = s.section and p.project is null
);
