alter table public.rates add column if not exists shifts_per_week numeric check (shifts_per_week > 0 and shifts_per_week <= 7);
comment on column public.rates.shifts_per_week is 'Индивидуальное число смен в неделю; NULL — расчет по графику.';
