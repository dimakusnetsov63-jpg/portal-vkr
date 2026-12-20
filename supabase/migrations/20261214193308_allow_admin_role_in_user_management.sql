create or replace function public.portal_require_admin()
returns public.portal_users
language plpgsql
stable
security definer
set search_path = public
as $function$
declare
  v_admin public.portal_users;
begin
  select * into v_admin
  from public.portal_users
  where id = public.portal_current_user_id();

  if not found or not v_admin.is_active or v_admin.role not in ('head','admin') then
    raise exception 'Недостаточно прав для управления пользователями' using errcode = '42501';
  end if;

  return v_admin;
end;
$function$;
