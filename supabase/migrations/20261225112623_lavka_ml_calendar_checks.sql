-- Aggregate-only training API, restricted to the authenticated worker gateway.
insert into lavka_plan.production_calendar(day,label,working) values
('2026-01-01','Праздничный день',false),
('2026-01-02','Праздничный день',false),
('2026-01-03','Праздничный день',false),
('2026-01-04','Праздничный день',false),
('2026-01-05','Праздничный день',false),
('2026-01-06','Праздничный день',false),
('2026-01-07','Праздничный день',false),
('2026-01-08','Праздничный день',false),
('2026-02-23','Праздничный день',false),
('2026-03-08','Праздничный день',false),
('2026-05-01','Праздничный день',false),
('2026-05-09','Праздничный день',false),
('2026-06-12','Праздничный день',false),
('2026-11-04','Праздничный день',false),
('2027-01-01','Праздничный день',false),
('2027-01-02','Праздничный день',false),
('2027-01-03','Праздничный день',false),
('2027-01-04','Праздничный день',false),
('2027-01-05','Праздничный день',false),
('2027-01-06','Праздничный день',false),
('2027-01-07','Праздничный день',false),
('2027-01-08','Праздничный день',false),
('2027-02-23','Праздничный день',false),
('2027-03-08','Праздничный день',false),
('2027-05-01','Праздничный день',false),
('2027-05-09','Праздничный день',false),
('2027-06-12','Праздничный день',false),
('2027-11-04','Праздничный день',false),
('2026-01-09','Перенос выходного',false),
('2026-03-09','Перенос выходного',false),
('2026-05-11','Перенос выходного',false),
('2026-12-31','Перенос выходного',false),
('2027-02-22','Перенос выходного',false),
('2027-05-03','Перенос выходного',false),
('2027-05-10','Перенос выходного',false),
('2027-06-14','Перенос выходного',false),
('2027-11-05','Перенос выходного',false),
('2027-12-31','Перенос выходного',false),
('2027-02-20','Рабочая суббота',true);
create table lavka_plan.ml_components(
 run_id bigint references lavka_plan.forecast_runs,city text,h int,components float8[],
 primary key(run_id,city,h)
);
revoke all on lavka_plan.ml_components from public,anon,authenticated;
create function public.lavka_training_input() returns jsonb language sql stable security definer set search_path='' as $$
 with latest as (select * from lavka_plan.forecast_runs order by id desc limit 1)
 select jsonb_build_object('base',id,'issued',issued,'rows',
 (select jsonb_agg(jsonb_build_object('city',city,'d',day,'n',actual) order by city,day)
 from lavka_plan.position_flow where run_id=id and day>issued-380))
 from latest where version='weekly-flow-1' and issued=(now() at time zone 'Europe/Moscow')::date
 and cutoff>=issued-7
$$;
revoke all on function public.lavka_training_input() from public,anon,authenticated;
grant execute on function public.lavka_training_input() to service_role;
create function public.lavka_submit_ml(base bigint,forecasts jsonb) returns bigint
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare src lavka_plan.forecast_runs; rid bigint;
begin
 perform pg_advisory_xact_lock(42597015);
 select * into src from lavka_plan.forecast_runs order by id desc limit 1;
 if src.id is distinct from base or src.version<>'weekly-flow-1' or src.issued<>(now() at time zone 'Europe/Moscow')::date
 then return null; end if;
 if jsonb_array_length(forecasts)<>60 then raise exception 'Missing forecasts'; end if;
 create temporary table ml_input(city text not null,h int not null check(h between 1 and 30),
 center float8 not null check(center between 0 and 100000),weights float8[] not null,
 errors float8[] not null,components float8[] not null,primary key(city,h)) on commit drop;
 insert into ml_input select * from jsonb_to_recordset(forecasts)
 as f(city text,h int,center float8,weights float8[],errors float8[],components float8[]);
 if (select count(*) from ml_input m join lavka_plan.forecast_backtests b
 on b.run_id=base and b.city=m.city and b.h=m.h
 where cardinality(m.weights)=5 and cardinality(m.components)=5 and cardinality(m.errors) between 20 and 30
 and (select abs(sum(w)-1)<0.00001 and min(w)>=0 from unnest(m.weights) w)
 and not exists(select from unnest(m.weights||m.components||m.errors) x where x is null or not(abs(x)<100000))
 and abs(m.center-(select sum(m.weights[j]*m.components[j]) from generate_series(1,5) j))<0.00001
 and m.center<=(select 3*max(actual) from lavka_plan.position_flow where run_id=base and city=m.city)
 )<>60 then raise exception 'Invalid ensemble'; end if;
 insert into lavka_plan.forecast_runs(issued,cutoff,version,revision)
 values(src.issued,src.cutoff,'ml-calendar-2',src.revision) on conflict do nothing returning id into rid;
 if rid is null then return null; end if;
 insert into lavka_plan.demand_daily_actuals select rid,address_id,city,district,area,address,job,day,tickets,sources
 from lavka_plan.demand_daily_actuals where run_id=base;
 insert into lavka_plan.forecast_backtests select rid,city,h,cardinality(errors),weights,errors from ml_input;
 insert into lavka_plan.ml_components select rid,city,h,components from ml_input;
 insert into lavka_plan.demand_forecasts
 with estimates as (
 select city,(select max(a.day) from lavka_plan.demand_daily_actuals a where a.run_id=base and a.city=m.city) as day,
 src.issued+h target,center,
 (select percentile_cont(array[0.025,0.1,0.5,0.9,0.975]) within group(order by v) from unnest(errors)v) q
 from ml_input m),
 activity as (
 select e.city,e.target,a.address_id,a.district,a.job,
 sum(cardinality(a.tickets)*power(0.87::float8,e.day-a.day)*
 (case when (e.target-a.day)%7=0 then 2 else 1 end)) s
 from estimates e join lavka_plan.demand_daily_actuals a on a.city=e.city and a.run_id=rid
 and a.day>e.day-28 group by e.city,e.target,a.address_id,a.district,a.job),
 shares as (
 select *,s/sum(s) over(partition by city,target) share from activity),
 amounts as (
 select s.*,q, greatest(0,center)*share amount
 from shares s join estimates using(city,target)),
 ranked as (
 select *, row_number() over(partition by city,target order by amount-floor(amount) desc,address_id,district,job) priority,
 round(sum(amount) over(partition by city,target))-sum(floor(amount)) over(partition by city,target) extra
 from amounts),
 totals as (select *,floor(amount)::int+(priority<=extra)::int n from ranked)
 select rid,address_id,district,job,target,n,
 case when q is not null then array[greatest(0,n+share*(q[1]-q[3])),greatest(0,n+share*(q[2]-q[3])),
 n+share*(q[4]-q[3]),n+share*(q[5]-q[3])] end from totals;

 if (select count(distinct target) from lavka_plan.demand_forecasts where run_id=rid)<>30 then raise exception 'Incomplete forecast'; end if;
 return rid;
end $$;
revoke all on function public.lavka_submit_ml(bigint,jsonb) from public,anon,authenticated;
grant execute on function public.lavka_submit_ml(bigint,jsonb) to service_role;
create or replace view lavka_plan.forecast_models as select distinct version,case when version='ml-calendar-2'
 then array['CatBoost','SARIMAX','ETS','weekday','last'] else array['last','mean7','ema','weekday','flow','trend'] end as components
 from lavka_plan.forecast_runs;
create function public.lavka_file_checks() returns jsonb language sql stable security invoker set search_path='' as $$
with raw as materialized (
select h.demand_date d,h.city,h.address_id,h.required_count,h.lavka_items
from public.address_demand_history h join public.addresses a on a.id=h.address_id
where h.project='Яндекс Лавка' and a.project=h.project and public.portal_can_view_section('analytics')
and h.demand_date>=(now() at time zone 'Europe/Moscow')::date-90),
tickets as (select r.d,r.city,r.address_id,i->>'key' as k,i->>'district' district,i->>'file' source
from raw r cross join lateral jsonb_array_elements(case when jsonb_typeof(lavka_items)='array' then lavka_items else '[]' end) i),
checks as (
select d,city,'Пустая детализация или неверный формат' issue,count(*) n from raw
where required_count>0 and (lavka_items is null or jsonb_typeof(lavka_items)<>'array' or lavka_items='[]') group by d,city
union all select d,city,'Дата в будущем или неизвестный регион',count(*) from raw
where d>(now() at time zone 'Europe/Moscow')::date or city not in ('Москва','Санкт-Петербург') group by d,city
union all select d,city,'Нет LPD, района или имени файла',count(*) from tickets
where nullif(trim(k),'') is null or nullif(trim(district),'') is null or district='Не определён' or nullif(source,'') is null group by d,city
union all select d,city,'Повторные строки LPD',count(*)-count(distinct k) from tickets where k<>'' group by d,city having count(*)>count(distinct k)
union all select d,city,'Один LPD на нескольких адресах',count(*) from
(select d,city,k from tickets where k<>'' group by d,city,k having count(distinct address_id)>1)s group by d,city)
select coalesce(jsonb_agg(jsonb_build_array(d,city,issue,n) order by d desc),'[]'::jsonb) from checks
$$;
revoke all on function public.lavka_file_checks() from public,anon;
grant execute on function public.lavka_file_checks() to authenticated;
