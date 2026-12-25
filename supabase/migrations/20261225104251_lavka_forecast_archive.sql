-- The job is owned by the migration role. Only the read RPC is exposed.
create schema lavka_plan;
revoke all on schema lavka_plan from public,anon,authenticated;
create table lavka_plan.forecast_runs(
 id bigint generated always as identity primary key,
 created_at timestamptz not null default now(), issued date not null, cutoff date not null,
 version text not null, revision text not null, unique(issued,version,revision)
);
create table lavka_plan.demand_daily_actuals(
 run_id bigint references lavka_plan.forecast_runs, address_id uuid, city text, district text,
 area text, address text, job text, day date, tickets text[], sources text[],
 primary key(run_id,address_id,district,job,day)
);
create table lavka_plan.forecast_backtests(
 run_id bigint references lavka_plan.forecast_runs,city text,h int, samples int,
 weights float8[], errors float8[], primary key(run_id,city,h)
);
create table lavka_plan.demand_forecasts(
 run_id bigint references lavka_plan.forecast_runs,address_id uuid, district text, job text,
 target date, prediction int check(prediction>=0), bounds float8[],
 primary key(run_id,address_id,district,job,target)
);
create index on lavka_plan.demand_forecasts(target,run_id);
create function lavka_plan.immutable() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'Immutable forecast archive'; end $$;
create trigger preserve_predictions before update or delete or truncate on lavka_plan.demand_forecasts
for each statement execute function lavka_plan.immutable();

create function lavka_plan.refresh() returns bigint language plpgsql
set search_path=pg_catalog,pg_temp as $$
declare today date := (now() at time zone 'Europe/Moscow')::date;
  rid bigint; last_day date; digest text;
begin
 if not pg_try_advisory_xact_lock(42597015) then return null; end if;
 create temp table raw_lavka on commit drop as
 select h.address_id,h.city,a.full_address as address,coalesce(h."position",'') job,
 h.demand_date as day, i->>'key' ticket,coalesce(i->>'file',h.import_id::text) source,
 coalesce(i->>'area','city') area,
 coalesce(nullif(trim(i->>'district'),''),nullif(a.district,''),'Не определён') district
 from public.address_demand_history h join public.addresses a on a.id=h.address_id
 cross join lateral jsonb_array_elements(h.lavka_items) i
 where h.project='Яндекс Лавка' and a.project=h.project and h.demand_date<=today
 and h.city in ('Москва','Санкт-Петербург') and nullif(trim(i->>'key'),'') is not null;
 if exists(select from raw_lavka group by day,ticket having count(distinct address_id)>1)
 then raise exception 'Conflicting daily LPD locations'; end if;
 select max(day),md5(string_agg(r::text,'|' order by r::text)) into last_day,digest from raw_lavka r;
 if last_day is null then return null; end if;
 insert into lavka_plan.forecast_runs(issued,cutoff,version,revision)
 values(today,last_day,'weekly-flow-1',digest) on conflict do nothing returning id into rid;
 if rid is null then drop table pg_temp.raw_lavka; return null; end if;
 insert into lavka_plan.demand_daily_actuals
 select rid,address_id,city,district,area,address,job,day,array_agg(ticket order by ticket),array_agg(distinct source)
 from (select distinct on(day,ticket) * from raw_lavka order by day,ticket,district,job,source) d
 group by address_id,city,district,area,address,job,day;

 -- Train using only observations at or before each rolling origin.
 create temp table daily_plan on commit drop as
 with daily as (select city,day,array_agg(distinct ticket) ids from raw_lavka group by city,day),
 paired as (select *,lag(ids) over w prev,lag(day) over w prevday from daily
 window w as(partition by city order by day))
 select city,day,cardinality(ids)::float8 n,
 case when prevday=day-1 then (select count(*) from unnest(ids) k where k=any(prev))::float8 end kept,
 case when prevday=day-1 then cardinality(prev) end old_n
 from paired;
 create temp table candidates on commit drop as
 with origins as (
 select d.city,d.day,d.n,h,case when h>0 then d.day+h else today-h end target
 from daily_plan d cross join generate_series(-30,30) h
 where (h<0 and d.day=(select max(day) from daily_plan where city=d.city))
 or (h>0 and exists(select from daily_plan e where e.city=d.city and e.day=d.day+h))
 ), features as (
 select o.*,avg(p.n) filter(where p.day>o.day-7) ma,
 sum(p.n*power(0.85,o.day-p.day))/sum(power(0.85,o.day-p.day)) ema,
 avg(p.n) filter(where (o.target-p.day)%7=0) weekday,
 sum(p.kept)/nullif(sum(p.old_n),0) retention,
 avg(p.n-p.kept) arrivals,
 regr_slope(p.n,(p.day-o.day)::float8) slope,count(*) days
 from origins o join daily_plan p on p.city=o.city and p.day between o.day-27 and o.day
 group by o.city,o.day,o.n,o.h,o.target
 )
 select f.city,f.day,f.target,f.h,t.n actual,
 array[f.n, f.ma, f.ema, coalesce(f.weekday,f.ma),
 case when retention is null then f.ma when retention>=1 then f.n+arrivals*(target-f.day)
 else f.n*power(retention,target-f.day)+arrivals*(1-power(retention,target-f.day))/(1-retention) end,
 greatest(0,f.ema+coalesce(slope,0)*least(7,target-f.day))] models
 from features f left join daily_plan t on f.city=t.city and t.day=f.target
 where f.h<0 or f.days>=7;
 insert into lavka_plan.forecast_backtests
 with scores as (
 select f.city,-f.h h,j,count(c.actual) samples,
 coalesce(1/(1+avg(abs(c.actual-c.models[j]))),case when j=1 then 1 else 0 end) score
 from candidates f cross join generate_series(1,6) j left join candidates c
 on c.city=f.city and c.h=least(30,f.target-f.day)
 where f.h<0 group by f.city,f.h,j),
 normalized as (select *,score/sum(score) over(partition by city,h) weight from scores),
 weights as (select city,h,max(samples) samples,array_agg(weight order by j) w from normalized group by city,h)
 select rid,b.city,b.h,b.samples,b.w,
 array(select c.actual-(select sum(b.w[j]*c.models[j]) from generate_series(1,6) j)
 from candidates c where c.city=b.city and c.h=least(30,f.target-f.day) order by c.target)
 from weights b join candidates f on f.city=b.city and f.h=-b.h;

 -- Allocate city totals using recent address activity and same-weekday shares.
 insert into lavka_plan.demand_forecasts
 with estimates as (
 select c.city,c.day,c.target,(select sum(b.weights[j]*c.models[j]) from generate_series(1,6) j) center,
 (select percentile_cont(array[0.025,0.1,0.5,0.9,0.975]) within group(order by v)
 from unnest(b.errors)v where b.samples>=8) q
 from candidates c join lavka_plan.forecast_backtests b on b.run_id=rid and b.city=c.city and b.h=-c.h
 where c.h<0),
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
 drop table pg_temp.raw_lavka,pg_temp.daily_plan,pg_temp.candidates;
 return rid;
end $$;
revoke all on function lavka_plan.refresh() from public,anon,authenticated;
alter table lavka_plan.forecast_runs enable row level security;
alter table lavka_plan.demand_daily_actuals enable row level security;
alter table lavka_plan.demand_forecasts enable row level security;
alter table lavka_plan.forecast_backtests enable row level security;
create policy read_runs on lavka_plan.forecast_runs for select to authenticated using (
 public.portal_can_view_section('analytics') and public.portal_can_view_section('demand')
 and public.portal_has_project('Яндекс Лавка') and public.portal_can_view_section('addresses'));
create policy read_actual on lavka_plan.demand_daily_actuals for select to authenticated using (
 run_id in (select id from lavka_plan.forecast_runs) and address_id in
 (select id from public.addresses where project='Яндекс Лавка'));
create policy read_predictions on lavka_plan.demand_forecasts for select to authenticated using (
 run_id in (select id from lavka_plan.forecast_runs) and address_id in
 (select id from public.addresses where project='Яндекс Лавка'));
grant usage on schema lavka_plan to authenticated;
grant select on lavka_plan.forecast_runs,lavka_plan.demand_daily_actuals,lavka_plan.demand_forecasts to authenticated;

create function public.lavka_forecast_data(archive bigint default null, lead_days int default 7)
returns jsonb language sql stable security invoker set search_path='' as $$
with runs as materialized (select * from lavka_plan.forecast_runs),
latest as (select max(id) id from runs),
daily as (select distinct on (issued) * from runs order by issued,id desc),
actual as materialized (select a.* from lavka_plan.demand_daily_actuals a,latest where a.run_id=latest.id),
dims as materialized (
 select distinct on(address_id,district,job) address_id,district,job,city,address,area
 from lavka_plan.demand_daily_actuals where run_id in (select id from runs where issued>=(select max(issued)-395 from runs) union all select archive)
 order by address_id,district,job,run_id desc),
points as materialized (select row_number() over(order by address_id,district,job) k,* from dims),
series as (
 select p.k,f.target,f.prediction,f.bounds,r.id,r.issued
 from lavka_plan.demand_forecasts f join runs r on f.run_id=r.id
 join points p using(address_id,district,job)
 where r.id=coalesce(archive,(select id from latest)) or (
 r.id in (select id from daily) and f.target<=(select max(issued) from runs)
 and (f.target-r.issued=lead_days or (f.target-r.issued in(1,3,7,14,30)
 and f.target>(select max(issued)-90 from runs))) and f.target>(select max(issued)-365 from runs))
)
select jsonb_build_object(
 'runs',(select jsonb_agg(jsonb_build_array(id,issued,cutoff,created_at,version) order by id desc) from runs),
 'points',(select jsonb_agg(jsonb_build_array(k,city,district,area,address,job,address_id)) from points),
 'facts',(select jsonb_agg(jsonb_build_array(k,day,cardinality(tickets))) from actual join points using(address_id,district,job)),
 'pred',(select jsonb_agg(jsonb_build_array(k,target,prediction,id,issued,bounds)) from series))
$$;
revoke all on function public.lavka_forecast_data(bigint,int) from public,anon;
grant execute on function public.lavka_forecast_data(bigint,int) to authenticated;
create view lavka_plan.demand_data_versions as select id,created_at,revision,cutoff from lavka_plan.forecast_runs;
create view lavka_plan.forecast_models as select distinct version, array['last','mean7','ema','weekday','flow','trend'] as components from lavka_plan.forecast_runs;
create view lavka_plan.demand_forecast_accuracy as
with confirmed as (select distinct run_id,city,day from lavka_plan.demand_daily_actuals),
 dimensions as (select distinct run_id,address_id,district,job,city from lavka_plan.demand_daily_actuals)
select f.run_id,f.address_id,f.job,f.district,f.target,f.target-r.issued horizon,c.run_id actual_version,
 f.prediction,coalesce(cardinality(a.tickets),0) actual,coalesce(cardinality(a.tickets),0)-f.prediction deviation,
 coalesce(cardinality(a.tickets),0) between f.bounds[2] and f.bounds[3] hit80,
 coalesce(cardinality(a.tickets),0) between f.bounds[1] and f.bounds[4] hit95
from lavka_plan.demand_forecasts f join dimensions d using(run_id,address_id,district,job)
join lavka_plan.forecast_runs r on r.id=f.run_id
join confirmed c on c.day=f.target and c.city=d.city and c.run_id>f.run_id
left join lavka_plan.demand_daily_actuals a on a.run_id=c.run_id and a.day=c.day and a.address_id=f.address_id and a.job=f.job and a.district=f.district;
create view lavka_plan.forecast_metrics as
select run_id,actual_version,horizon,avg(abs(deviation)) mae,sqrt(avg(deviation::float8^2)) rmse,
 sum(abs(deviation))::float8/nullif(sum(actual),0) wape,-sum(deviation)::float8/nullif(sum(actual),0) bias
from lavka_plan.demand_forecast_accuracy group by run_id,actual_version,horizon;
create view lavka_plan.demand_anomalies as
with counts as (select run_id,city,day,sum(cardinality(tickets)) n,count(distinct address_id) points
 from lavka_plan.demand_daily_actuals group by 1,2,3),
limits as (select run_id,city,percentile_cont(array[0.25,0.75]) within group(order by n) q
 from counts group by 1,2)
select * from counts join limits using(run_id,city) where n<q[1]-1.5*(q[2]-q[1]) or n>q[2]+1.5*(q[2]-q[1]);
create table lavka_plan.production_calendar(day date primary key, label text not null, working boolean not null);
create view lavka_plan.position_flow as
with days as (select run_id,city,day,array_agg(distinct t) keys
 from lavka_plan.demand_daily_actuals cross join lateral unnest(tickets) t group by 1,2,3),
 pairs as (select *,lag(keys) over w previous,lag(day) over w prior_date from days
 window w as(partition by run_id,city order by day))
select run_id,city,day,cardinality(keys) actual,
 case when day=prior_date+1 then (select count(*) from unnest(keys) k where not(k=any(previous))) end new_positions,
 case when day=prior_date+1 then (select count(*) from unnest(previous) k where not(k=any(keys))) end removed_positions
from pairs;
revoke all on all tables in schema lavka_plan from anon,public,authenticated;
grant select on lavka_plan.forecast_runs,lavka_plan.demand_daily_actuals,lavka_plan.demand_forecasts to authenticated;
do $$ begin if to_regclass('cron.job') is not null then perform cron.schedule('lavka-forecast-refresh','17,47 * * * *','select lavka_plan.refresh()');
end if; end $$;
