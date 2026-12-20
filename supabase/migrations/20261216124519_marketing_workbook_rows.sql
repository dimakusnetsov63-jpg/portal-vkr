create table public.marketing_workbook_rows(id bigint generated always as identity primary key, source text not null, sheet text not null,row_number int not null,label text not null,row_kind text not null,values jsonb not null,formulas jsonb not null,unique(source,sheet,row_number));
alter table public.marketing_workbook_rows enable row level security;
create policy marketing_read on public.marketing_workbook_rows for select to authenticated using(public.portal_can_view_section('marketing'));
revoke all on public.marketing_workbook_rows from public, anon, authenticated;
revoke all on sequence public.marketing_workbook_rows_id_seq from public, anon, authenticated;
grant select on public.marketing_workbook_rows to authenticated;

grant select, insert, update, delete on public.marketing_workbook_rows to service_role;
grant usage, select on sequence public.marketing_workbook_rows_id_seq to service_role;
