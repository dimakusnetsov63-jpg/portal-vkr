alter table public.rates add column if not exists bonus_per_month numeric check (bonus_per_month >= 0);
comment on column public.rates.bonus_per_month is 'Средняя премия за месяц, не включенная в сменный доход.';
