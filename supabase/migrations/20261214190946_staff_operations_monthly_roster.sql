-- Schema only. Employee records are migrated separately from source control.
alter table public.staff_schedule_months add column operations_roster jsonb check (jsonb_typeof(operations_roster)='array');
