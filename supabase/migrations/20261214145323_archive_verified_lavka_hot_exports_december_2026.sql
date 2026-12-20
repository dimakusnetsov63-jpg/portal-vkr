-- Schema only. The original one-off production archive and correction are not replayed.
create schema if not exists lavka_audit;
create table lavka_audit.excluded_hot_202612 as select h.* from public.address_demand_history h where project='Яндекс Лавка' and demand_date in ('2026-12-12','2026-12-13') and import_id is null with no data;
create table lavka_audit.card_counts_before_202612 as select a.id,a.required_count,coalesce(h.required_count,0) as corrected_count from public.addresses a left join public.address_demand_history h on h.address_id=a.id and h.demand_date='2026-12-11' where a.project='Яндекс Лавка' and a.source='excel' and a.archived_at is null and a.required_count is distinct from coalesce(h.required_count,0) with no data;
revoke all on schema lavka_audit from public,anon,authenticated;
revoke all on lavka_audit.excluded_hot_202612,lavka_audit.card_counts_before_202612 from public,anon,authenticated;
