-- Store source observations separately from the unique daily headcount.
alter table public.address_demand_history
  add column lavka_items jsonb check (jsonb_typeof(lavka_items) = 'array');
alter table public.addresses
  add column lavka_aliases text[] not null default '{}';
comment on column public.address_demand_history.lavka_items is
  'Original Lavka observations per card/day, including repeat mentions of one ticket.';
