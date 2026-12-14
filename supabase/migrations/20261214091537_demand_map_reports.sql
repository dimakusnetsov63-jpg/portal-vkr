create table public.demand_map_reports (
  report_id text primary key,
  project text not null,
  gzip_base64 text not null
);
alter table public.demand_map_reports enable row level security;
revoke all on public.demand_map_reports from public, anon, authenticated;
grant select on public.demand_map_reports to authenticated;
create policy demand_map_reports_read on public.demand_map_reports
  for select to authenticated using (
    public.portal_can_view_section('demand') and public.portal_has_project(project)
  );
