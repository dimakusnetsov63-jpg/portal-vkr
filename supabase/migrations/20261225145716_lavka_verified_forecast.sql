-- Confirmations bind a control total to a specific set of address / LPD pairs.
create table lavka_plan.confirmed_days(
 city text not null, day date not null, snapshot bigint not null references lavka_plan.forecast_runs,
 expected integer not null check(expected>=0), confirmed_at timestamptz not null default now(),
 operator_id uuid not null, primary key(city,day,snapshot)
);
revoke all on lavka_plan.confirmed_days from public,anon,authenticated;
create function lavka_plan.day_signature(batch bigint, town text, d date)
returns text language sql stable set search_path='' as $$
 select md5(coalesce(string_agg(jsonb_build_array(address_id,district,job,tickets)::text,'|' order by address_id,district,job),''))
 from lavka_plan.demand_daily_actuals where run_id=batch and city=town and day=d
$$;
revoke all on function lavka_plan.day_signature(bigint,text,date) from public,anon,authenticated;
create function public.lavka_confirm_total(batch bigint,town text,d date,control_total integer)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from public.portal_users where id=public.portal_current_user_id() and is_active and role in ('admin','head'))
 or not public.portal_has_project('Яндекс Лавка') or not public.portal_can_view_section('analytics')
 or not public.portal_can_view_section('demand') or not public.portal_can_view_section('addresses')
 then raise exception 'Access denied'; end if;
 perform pg_advisory_xact_lock(42597015);
 if batch is distinct from (select max(id) from lavka_plan.forecast_runs)
 or town not in ('Москва','Санкт-Петербург') or d not between (now() at time zone 'Europe/Moscow')::date-365 and (now() at time zone 'Europe/Moscow')::date
 or control_total is distinct from (select coalesce(sum(cardinality(tickets)),0) from lavka_plan.demand_daily_actuals where run_id=batch and city=town and day=d)
 then raise exception 'Control total or snapshot mismatch'; end if;
 insert into lavka_plan.confirmed_days(city,day,snapshot,expected,operator_id)
 values(town,d,batch,control_total,public.portal_current_user_id()) on conflict do nothing;
 return true;
end $$;
revoke all on function public.lavka_confirm_total(bigint,text,date,integer) from public,anon;
grant execute on function public.lavka_confirm_total(bigint,text,date,integer) to authenticated;
create view lavka_plan.checked_flow as
select f.*,exists(select from lavka_plan.confirmed_days c where c.city=f.city and c.day=f.day and c.snapshot<=f.run_id
 and lavka_plan.day_signature(c.snapshot,c.city,c.day)=lavka_plan.day_signature(f.run_id,c.city,c.day)) verified
from lavka_plan.position_flow f
union all
select distinct r.id,c.city,c.day,0::bigint,null::bigint,null::bigint,true from lavka_plan.confirmed_days c
join lavka_plan.forecast_runs r on r.id>=c.snapshot where c.expected=0 and not exists(
 select from lavka_plan.demand_daily_actuals a where a.run_id=r.id and a.city=c.city and a.day=c.day);
revoke all on lavka_plan.checked_flow from public,anon,authenticated;
create function lavka_plan.confirmations() returns jsonb language sql stable security definer set search_path='' as $$
 select case when public.portal_has_project('Яндекс Лавка') and public.portal_can_view_section('analytics')
 and public.portal_can_view_section('demand') and public.portal_can_view_section('addresses') then
 (select coalesce(jsonb_agg(jsonb_build_array(c.city,c.day,c.confirmed_at,c.snapshot)),'[]')
 from lavka_plan.confirmed_days c where lavka_plan.day_signature(c.snapshot,c.city,c.day)=
 lavka_plan.day_signature((select max(id) from lavka_plan.forecast_runs),c.city,c.day))
 else '[]'::jsonb end
$$;
revoke all on function lavka_plan.confirmations() from public,anon;
grant execute on function lavka_plan.confirmations() to authenticated;
create function lavka_plan.can_confirm() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.portal_users where id=public.portal_current_user_id() and is_active and role in ('admin','head'))
$$;
revoke all on function lavka_plan.can_confirm() from public,anon;
grant execute on function lavka_plan.can_confirm() to authenticated;

create or replace function lavka_plan.refresh() returns bigint language plpgsql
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
 last_day:=greatest(last_day,(select max(day) from lavka_plan.confirmed_days where expected=0));
 if last_day is null then return null; end if;
 insert into lavka_plan.forecast_runs(issued,cutoff,version,revision)
 values(today,last_day,'last-3',digest||':'||coalesce((select extract(epoch from max(confirmed_at))::text from lavka_plan.confirmed_days),'')) on conflict do nothing returning id into rid;
 if rid is null then drop table pg_temp.raw_lavka; return null; end if;
 insert into lavka_plan.demand_daily_actuals
 select rid,address_id,city,district,area,address,job,day,array_agg(ticket order by ticket),array_agg(distinct source)
 from (select distinct on(day,ticket) * from raw_lavka order by day,ticket,district,job,source) d
 group by address_id,city,district,area,address,job,day;


 insert into lavka_plan.demand_forecasts
 with ends as (select city,max(day) as last from lavka_plan.checked_flow where run_id=rid group by city),
 points as (select distinct city,address_id,district,job from lavka_plan.demand_daily_actuals where run_id=rid)
 select rid,p.address_id,p.district,p.job,today+h,coalesce(cardinality(a.tickets),0),null
 from points p join ends e using(city)
 cross join generate_series(1,30) h
 left join lavka_plan.demand_daily_actuals a on a.run_id=rid and a.address_id=p.address_id
 and a.district=p.district and a.job=p.job and a.day=e.last
 where e.last>=today-7 and (a.day is not null or exists(select from lavka_plan.checked_flow z
 where z.run_id=rid and z.city=p.city and z.day=e.last and z.verified));
 drop table pg_temp.raw_lavka;
 return rid;
end $$;

create or replace function public.lavka_training_input() returns jsonb language sql stable security definer set search_path='' as $$
 with latest as (select * from lavka_plan.forecast_runs order by id desc limit 1)
 select jsonb_build_object('base',id,'issued',issued,'rows',
 (select jsonb_agg(jsonb_build_object('city',city,'d',day,'n',actual,'verified',verified) order by city,day)
 from lavka_plan.checked_flow where run_id=id and day>issued-380))
 from latest where version in ('last-3') and issued=(now() at time zone 'Europe/Moscow')::date
 and cutoff>=issued-7
$$;
revoke all on function public.lavka_training_input() from public,anon,authenticated;
grant execute on function public.lavka_training_input() to service_role;
create or replace function public.lavka_submit_ml(base bigint,forecasts jsonb) returns bigint
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare src lavka_plan.forecast_runs; rid bigint;
begin
 perform pg_advisory_xact_lock(42597015);
 select * into src from lavka_plan.forecast_runs order by id desc limit 1;
 if src.id is distinct from base or src.version not in ('last-3') or src.issued<>(now() at time zone 'Europe/Moscow')::date
 then return null; end if;
 if jsonb_array_length(forecasts)<>60 then raise exception 'Missing forecasts'; end if;
 create temporary table ml_input(city text not null,h int not null check(h between 1 and 30),
 center float8 not null check(center between 0 and 100000),weights float8[] not null,
 errors float8[] not null,components float8[] not null,primary key(city,h)) on commit drop;
 insert into ml_input select * from jsonb_to_recordset(forecasts)
 as f(city text,h int,center float8,weights float8[],errors float8[],components float8[]);
 if (select count(*) from ml_input m join (select distinct city from lavka_plan.demand_daily_actuals where run_id=base) b on m.city=b.city
 where (select count(distinct city) from ml_input)=2 and cardinality(m.weights)=5 and cardinality(m.components)=5 and cardinality(m.errors) between 0 and 90 and (cardinality(m.errors)>=10 or m.weights[5]=1)
 and (select abs(sum(w)-1)<0.00001 and min(w)>=0 from unnest(m.weights) w)
 and not exists(select from unnest(m.weights||m.components||m.errors) x where x is null or not(abs(x)<100000))
 and abs(m.center-(select sum(m.weights[j]*m.components[j]) from generate_series(1,5) j))<0.00001
 and m.center<=(select 3*max(actual) from lavka_plan.position_flow where run_id=base and city=m.city)
 )<>60 then raise exception 'Invalid ensemble'; end if;
 insert into lavka_plan.forecast_runs(issued,cutoff,version,revision)
 values(src.issued,src.cutoff,'guarded-3',src.revision) on conflict do nothing returning id into rid;
 if rid is null then return null; end if;
 insert into lavka_plan.demand_daily_actuals select rid,address_id,city,district,area,address,job,day,tickets,sources
 from lavka_plan.demand_daily_actuals where run_id=base;
 insert into lavka_plan.forecast_backtests select rid,city,h,cardinality(errors),weights,errors from ml_input;
 insert into lavka_plan.ml_components select rid,city,h,components from ml_input;
 insert into lavka_plan.demand_forecasts
 with estimates as (
 select city,(select max(a.day) from lavka_plan.checked_flow a where a.run_id=base and a.city=m.city) as day,
 src.issued+h target,center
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
 select s.*, greatest(0,center)*share amount
 from shares s join estimates using(city,target)),
 ranked as (
 select *, row_number() over(partition by city,target order by amount-floor(amount) desc,address_id,district,job) priority,
 round(sum(amount) over(partition by city,target))-sum(floor(amount)) over(partition by city,target) extra
 from amounts),
 totals as (select *,floor(amount)::int+(priority<=extra)::int n from ranked)
 select rid,address_id,district,job,target,n,
 null::float8[] from totals t where not exists(
 select from ml_input m where m.city=t.city and m.h=t.target-src.issued and m.weights[5]=1);
 insert into lavka_plan.demand_forecasts
 select rid,f.address_id,f.district,f.job,f.target,f.prediction,null
 from lavka_plan.demand_forecasts f join (select distinct address_id,district,job,city from lavka_plan.demand_daily_actuals where run_id=base) a using(address_id,district,job)
 join ml_input m on m.city=a.city and m.h=f.target-src.issued
 where f.run_id=base and m.weights[5]=1;

 if (select count(distinct target) from lavka_plan.demand_forecasts where run_id=rid)<>30 then raise exception 'Incomplete forecast'; end if;
 return rid;
end $$;
revoke all on function public.lavka_submit_ml(bigint,jsonb) from public,anon,authenticated;
grant execute on function public.lavka_submit_ml(bigint,jsonb) to service_role;

create or replace function public.lavka_forecast_data(archive bigint default null, lead_days int default 7)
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
 select p.k,f.target,f.prediction,null::float8[] as bounds,r.id,r.issued
 from lavka_plan.demand_forecasts f join runs r on f.run_id=r.id
 join points p using(address_id,district,job)
 where r.id=coalesce(archive,(select id from latest)) or (
 r.id in (select id from daily)
 and (f.target-r.issued=lead_days or (f.target-r.issued in(1,3,7,14,30)
 and f.target>(select max(issued)-90 from runs))) and f.target>(select max(issued)-365 from runs))
)
select jsonb_build_object(
 'confirmed',lavka_plan.confirmations(),
 'canConfirm',lavka_plan.can_confirm(),
 'runs',(select jsonb_agg(jsonb_build_array(id,issued,cutoff,created_at,version) order by id desc) from runs),
 'points',(select jsonb_agg(jsonb_build_array(k,city,district,area,address,job,address_id)) from points),
 'facts',(select jsonb_agg(jsonb_build_array(k,day,cardinality(tickets))) from actual join points using(address_id,district,job)),
 'pred',(select jsonb_agg(jsonb_build_array(k,target,prediction,id,issued,bounds)) from series))
$$;
revoke all on function public.lavka_forecast_data(bigint,int) from public,anon;
grant execute on function public.lavka_forecast_data(bigint,int) to authenticated;

create or replace view lavka_plan.demand_forecast_accuracy as
with confirmed as (select distinct run_id,city,day from lavka_plan.checked_flow where verified),
 dimensions as (select distinct run_id,address_id,district,job,city from lavka_plan.demand_daily_actuals)
select f.run_id,f.address_id,f.job,f.district,f.target,f.target-r.issued horizon,c.run_id actual_version,
 f.prediction,coalesce(cardinality(a.tickets),0) actual,coalesce(cardinality(a.tickets),0)-f.prediction deviation,
 null::boolean hit80,null::boolean hit95
from lavka_plan.demand_forecasts f join dimensions d using(run_id,address_id,district,job)
join lavka_plan.forecast_runs r on r.id=f.run_id
join confirmed c on c.day=f.target and c.city=d.city and c.run_id>f.run_id
left join lavka_plan.demand_daily_actuals a on a.run_id=c.run_id and a.day=c.day and a.address_id=f.address_id and a.job=f.job and a.district=f.district;

create or replace view lavka_plan.forecast_models as select distinct version,case
 when version in ('guarded-3','ml-calendar-2') then array['CatBoost','SARIMAX','ETS','weekday','last']
 when version='last-3' then array['last']
 else array['last','mean7','ema','weekday','flow','trend'] end components from lavka_plan.forecast_runs;
