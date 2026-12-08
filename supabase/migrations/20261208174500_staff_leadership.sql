-- Leadership is a schedule group, never a source of lead capacity.
create or replace function public.normalize_staff_leadership_roster()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.roster := coalesce((
    select jsonb_agg(
      case when x->>'group' = 'leadership'
        or lower(btrim(coalesce(x->>'role',''))) ~ '^(ведущ(ий|ая|ие)|старш(ий|ая|ие)|руководител|рук[.]?($|[[:space:]])|начальник|директор)'
      then jsonb_set(jsonb_set(x,'{group}','"leadership"'::jsonb),'{quota}','"none"'::jsonb)
      else x end order by n)
    from jsonb_array_elements(new.roster) with ordinality as a(x,n)
  ), '[]'::jsonb);
  return new;
end;
$$;
revoke all on function public.normalize_staff_leadership_roster() from public, anon, authenticated;
create trigger staff_normalize_leadership before insert or update of roster on public.staff_schedule_months
for each row execute function public.normalize_staff_leadership_roster();
update public.staff_schedule_months m set roster=m.roster
where exists (
 select 1 from jsonb_array_elements(m.roster) x
 where x->>'group'='leadership'
 or lower(btrim(coalesce(x->>'role',''))) ~ '^(ведущ(ий|ая|ие)|старш(ий|ая|ие)|руководител|рук[.]?($|[[:space:]])|начальник|директор)'
);
