alter table public.quality_review_scores drop constraint quality_review_scores_note_len;
alter table public.quality_review_scores add constraint quality_review_scores_note_len check (note is null or char_length(note)<=1000 or (source_rule is not null and char_length(note)<=12000));
create or replace function public.quality_keep_history_template_archived() returns trigger language plpgsql set search_path='' as $$
begin
 if coalesce((old.source_spec->>'historical')::boolean,false) and (new.archived_at is null or new.source_spec is distinct from old.source_spec) then raise exception 'Исторический шаблон доступен только для чтения' using errcode='23514'; end if;
 return new;
end; $$;
create trigger quality_keep_history_template_archived before update on public.quality_checklists for each row execute function public.quality_keep_history_template_archived();
revoke all on function public.quality_keep_history_template_archived() from public,anon,authenticated;