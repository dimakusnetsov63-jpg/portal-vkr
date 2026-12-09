-- Return only catalog metadata; search the complete body in PostgreSQL.
-- SECURITY INVOKER intentionally preserves the existing RLS rules.
create or replace function public.knowledge_catalog(p_query text default '')
returns table (
 id uuid, title text, category text, project text, project_option_id uuid,
 source_url text, source_note text, archived boolean, created_at timestamptz,
 updated_at timestamptz, has_body boolean
)
language sql stable security invoker set search_path = ''
as $$
 select k.id,k.title,k.category,coalesce(o.value,k.project),k.project_option_id,
 k.source_url,k.source_note,k.archived,k.created_at,k.updated_at,k.body<>''
 from public.knowledge_materials k
 left join public.candidate_list_options o on o.id=k.project_option_id and o.list_type='project'
 where not exists (
   select 1
   from regexp_split_to_table(btrim(replace(lower(coalesce(p_query,'')),'ё','е')),'[[:space:]]+') as terms(term)
   where term<>'' and strpos(replace(lower(concat_ws(' ',k.title,coalesce(o.value,k.project),k.body,k.source_note)),'ё','е'),term)=0
 )
 order by k.title,k.id;
$$;
revoke all on function public.knowledge_catalog(text) from public,anon,authenticated;
grant execute on function public.knowledge_catalog(text) to authenticated,service_role;
