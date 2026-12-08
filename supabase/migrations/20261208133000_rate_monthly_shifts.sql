alter table public.rates add column if not exists shifts_per_month integer check (shifts_per_month between 1 and 31);
comment on column public.rates.shifts_per_month is 'Индивидуальное число смен в месяц; NULL — расчет по графику.';
