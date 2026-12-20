create table public.project_demand_updates(project text primary key, updated_at timestamptz not null, estimated boolean not null default false);
alter table public.project_demand_updates enable row level security;
create policy read_demand_updates on public.project_demand_updates for select to authenticated using(public.portal_has_project(project));
revoke all on public.project_demand_updates from public, anon, authenticated;
grant select on public.project_demand_updates to authenticated;
create function public.track_project_demand_update() returns trigger language plpgsql security definer set search_path='' as $$
declare p text; before_row jsonb; after_row jsonb;
begin
 if TG_OP='UPDATE' then
 before_row=to_jsonb(OLD); after_row=to_jsonb(NEW);
 if TG_TABLE_NAME='addresses' then
 if (before_row->'project',before_row->'city',before_row->'position',before_row->'full_address',before_row->'required_count',before_row->'archived_at') is not distinct from
 (after_row->'project',after_row->'city',after_row->'position',after_row->'full_address',after_row->'required_count',after_row->'archived_at') then return NEW; end if;
 elsif (before_row - array['updated_at','created_at']) is not distinct from (after_row - array['updated_at','created_at']) then return NEW;
 end if;
 end if;
 for p in select distinct value from unnest(case when TG_OP='INSERT' then array[NEW.project] when TG_OP='DELETE' then array[OLD.project] else array[OLD.project,NEW.project] end) value loop
 insert into public.project_demand_updates values(p,clock_timestamp(),false)
 on conflict(project) do update set updated_at=greatest(project_demand_updates.updated_at,excluded.updated_at),estimated=false;
 end loop;
 return null;
end $$;
revoke all on function public.track_project_demand_update() from public,anon,authenticated;
create trigger demand_change_stamp after insert or update or delete on public.addresses for each row execute function public.track_project_demand_update();
create trigger demand_change_stamp after insert or update or delete on public.staffing_demand for each row execute function public.track_project_demand_update();
create trigger demand_change_stamp after insert or update or delete on public.address_demand_history for each row execute function public.track_project_demand_update();
insert into public.project_demand_updates
select project,max(stamp),true from (
select project,created_at stamp from public.addresses
union all select project,updated_at from public.staffing_demand
union all select project,updated_at from public.address_demand_history) s group by project;
create function public.portal_demand_updates() returns setof public.project_demand_updates language sql stable security invoker set search_path='' as $$select * from public.project_demand_updates order by project$$;
revoke all on function public.portal_demand_updates() from public;
grant execute on function public.portal_demand_updates() to authenticated;

grant select, insert, update, delete on public.project_demand_updates to service_role;
