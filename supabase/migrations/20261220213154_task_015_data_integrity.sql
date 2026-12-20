-- Existing duplicate groups must be reconciled explicitly before applying.
-- A conflicting row aborts the transaction without discarding history.
alter table public.staffing_demand
  drop constraint staffing_demand_unique_key,
  add constraint staffing_demand_unique_key
    unique nulls not distinct (project, city, position, demand_date, address);

-- Even a snapshot hidden from the caller must block deletion of its card.
alter table public.address_demand_history
  drop constraint address_demand_history_address_id_fkey,
  add constraint address_demand_history_address_id_fkey
    foreign key (address_id) references public.addresses(id) on delete restrict;

-- Address cards have no general DELETE grant for portal users.
-- The narrowly scoped exception below verifies the operator and every row
-- before deleting, and keeps the undo in one transaction.
create function public.revert_staffing_demand_import(p_import_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  entry public.staffing_demand_imports;
  removed_cards integer;
  failed_constraint text;
begin
  if not public.portal_can_edit_section('settings')
     or not public.portal_can_edit_section('addresses')
     or not public.portal_can_view_section('demand') then
    raise exception 'Недостаточно прав для отмены импорта' using errcode = '42501';
  end if;

  select * into entry
  from public.staffing_demand_imports
  where id = p_import_id and public.portal_has_project(project)
  for update;

  if not found then
    raise exception 'Импорт недоступен' using errcode = '42501';
  end if;
  if entry.status = 'reverted' then
    return;
  end if;
  if entry.dry_run or entry.updated_rows <> 0 or entry.zeroed_rows <> 0 then
    raise exception 'Этот импорт нельзя отменить';
  end if;

  perform 1 from public.addresses where import_id = entry.id for update;
  perform 1 from public.address_demand_history where import_id = entry.id for update;

  if exists (
    select 1 from public.addresses a
    where a.import_id = entry.id
      and (a.project <> entry.project or not public.portal_can_view_address(a.id))
  ) or exists (
    select 1 from public.address_demand_history h
    where h.import_id = entry.id
      and (h.project <> entry.project or not public.portal_can_view_address(h.address_id))
  ) then
    raise exception 'Часть записей импорта недоступна' using errcode = '42501';
  end if;

  if exists (
    select 1 from public.addresses
    where import_id = entry.id and updated_at > created_at
  ) then
    raise exception 'Карточки изменены после импорта. Отмена импорта остановлена';
  end if;

  delete from public.address_demand_history where import_id = entry.id;
  delete from public.addresses where import_id = entry.id and project = entry.project;
  get diagnostics removed_cards = row_count;
  if removed_cards <> entry.new_rows then
    raise exception 'Число карточек изменилось. Отмена импорта остановлена';
  end if;

  update public.staffing_demand_imports
  set status = 'reverted'
  where id = entry.id;
exception
  when foreign_key_violation or restrict_violation then
    get stacked diagnostics failed_constraint = constraint_name;
    if failed_constraint is distinct from 'address_demand_history_address_id_fkey' then
      raise;
    end if;
    raise exception 'Импорт нельзя отменить: у его адресов есть снимки из других загрузок'
      using errcode = '23503';
end;
$$;

revoke all on function public.revert_staffing_demand_import(uuid) from public, anon;
grant execute on function public.revert_staffing_demand_import(uuid) to authenticated;
