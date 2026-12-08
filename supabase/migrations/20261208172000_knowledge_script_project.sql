alter table public.knowledge_materials add column project_option_id uuid references public.candidate_list_options(id) on delete set null;
create index knowledge_materials_project_option_idx on public.knowledge_materials(project_option_id);
update public.knowledge_materials k
set project_option_id = o.id, project = o.value
from public.candidate_list_options o
where k.category='scripts' and o.list_type='project'
and o.value = case
  when k.project='Бургер Кинг' then 'Бургер кинг Россия'
  when k.project='Ростикс' and k.body ilike '%РОСТИКС (Артрест)%' then 'Ростикс Артрест'
  when k.title ilike '%Мастер Деливери Таксопарк%' then 'Мастер Деливери Таксопарк'
  when k.title ilike '%Азбука Вкуса%' then 'Азбука вкуса'
  when k.title ilike '%Кухня на районе%' then 'Кухня на районе'
  when k.title ilike '%Русский Хлеб%' then 'Русский Хлеб'
  when k.title ilike '%СберЛогистика%' then 'Сберлогистика'
  when k.title ilike '%Милти%' then 'Милти'
  else k.project end;
update public.knowledge_materials set title='Самокат — велокурьер (16.10)' where category='scripts' and not archived and project='Самокат' and source_note like '%строка 12.%';
update public.knowledge_materials set title='Самокат — велокурьер (другая версия)' where category='scripts' and not archived and project='Самокат' and source_note like '%строка 13.%';
update public.knowledge_materials set source_note=source_note || ' Общий сценарий без конкретного проекта.' where category='scripts' and title ilike '%по общим вакансиям%' and project_option_id is null;
