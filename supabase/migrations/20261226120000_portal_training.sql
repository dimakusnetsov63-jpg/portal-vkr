create table public.training_courses (
 id text primary key, version integer not null default 1, spec jsonb not null
);
create table public.training_progress (
 learner uuid references public.portal_users on delete cascade,
 course text references public.training_courses on delete cascade,
 version integer not null, state jsonb not null,
 primary key(learner,course)
);
create table public.training_departments (
 learner uuid primary key references public.portal_users on delete cascade,
 department text not null
);
alter table public.training_courses enable row level security;
alter table public.training_progress enable row level security;
alter table public.training_departments enable row level security;
revoke all on public.training_courses,public.training_progress,public.training_departments from public,anon,authenticated;

insert into public.training_courses(id,spec)
select 'section-'||page,jsonb_build_object('title',title,'page',page,'auto',true,'enabled',true,'roles','[]'::jsonb,
 'steps',jsonb_build_array(jsonb_build_object('target','title','text',intro),
 jsonb_build_object('target','content','text',guide)))
from (values
 ('overview','Обзор','На портале вы работаете с проектами и персоналом. В меню собраны доступные вам разделы.','Сводка ещё готовится. Здесь перечислены данные, которые понадобятся для её запуска.'),
 ('demand','Потребность','Выберите проект и период, чтобы узнать, сколько сотрудников нужно на смену.','Найдите объект в строках таблицы и дату в заголовке. Сравните потребность по дням перед подбором людей.'),
 ('addresses','Адреса','Здесь собраны объекты проектов. Для поиска укажите часть адреса.','Выберите строку объекта, чтобы изучить карточку. Перед работой проверьте проект и город.'),
 ('candidates','Кандидаты','Здесь можно проследить путь кандидата от первого контакта до выхода.','Сузьте список по статусу. Он показывает текущий этап подбора. Откройте карточку и проверьте историю перед звонком.'),
 ('vacancies','Описание вакансий','Найдите вакансию нужного проекта перед разговором с кандидатом.','Сверьте график, оплату и требования. Используйте актуальные условия при ответе на вопросы.'),
 ('contracts','Договоры','Здесь собраны инструменты для работы с договорами.','Перед подготовкой документа сверьте проект, данные исполнителя и даты.'),
 ('rates','Ставки','Найдите условия оплаты для нужного проекта.','Откройте строку ставки и проверьте период действия перед расчётом.'),
 ('knowledge','База знаний','Здесь находятся рабочие инструкции и скрипты разговоров.','Выберите материал из списка. Найдите нужный заголовок и следуйте инструкции по порядку.'),
 ('staff','График и контакты','Найдите сотрудника и уточните, когда он работает.','Сверьте дату в графике и контакт сотрудника перед обращением.'),
 ('quality','Контроль качества','Здесь собраны результаты проверок работы сотрудников.','Выберите направление и период. Смотрите оценки по критериям, чтобы найти причины снижения балла.'),
 ('marketing','Маркетинг','Здесь собраны данные о привлечении кандидатов.','Сверьте период перед сравнением показателей каналов привлечения.'),
 ('analytics','Аналитика','Здесь можно сравнить показатели работы за период.','Сначала проверьте выбранный период и проект. Сравнивайте показатели за одинаковые периоды.'),
 ('notifications','Уведомления','Этот раздел предназначен для сообщений о событиях портала.','Лента ещё в разработке. Сейчас на странице описано, что появится после запуска.'),
 ('settings','Настройки','Здесь можно посмотреть профиль и настроить отображение таблиц.','Проверьте имя и роль в профиле. Выберите удобную плотность строк для работы с таблицами.')
) s(page,title,intro,guide);

insert into public.training_courses(id,spec) values
('intro','{"title":"Знакомство с порталом","auto":true,"enabled":true,"roles":[],"steps":[
{"target":"title","text":"Здесь видно, какой раздел открыт. Портал объединяет рабочие данные по вашим проектам."},
{"target":"menu","text":"Меню открывает рабочие разделы. Выберите нужное название для перехода."},
{"target":"search","text":"Нажмите для быстрого перехода по порталу. С клавиатуры используйте Ctrl + K или ⌘ + K."},
{"target":"profile","text":"Нажмите на инициалы, чтобы увидеть имя и роль или выйти из учётной записи."},
{"target":"help","text":"Здесь можно повторить обучение, открыть инструкции и узнать назначение любой поддерживаемой кнопки."}
]}'),
('demo','{"title":"Практика поиска","auto":false,"enabled":true,"roles":[],"steps":[
{"target":"demo","action":"click","text":"Откройте учебный поиск.","value":"Поиск"},
{"target":"demo","action":"input","text":"Введите слово «Помощь».","value":"Помощь"},
{"target":"demo","action":"select","text":"Выберите найденный раздел «Помощь».","value":"Помощь"},
{"target":"demo","action":"click","text":"Откройте результат.","value":"Открыть помощь"}]}');

update public.training_courses t set spec=jsonb_set(t.spec,'{steps}',(t.spec->'steps') ||
 jsonb_build_array(jsonb_build_object('target',s.page||'-new','edit',s.page,'text',s.guide)))
from (values
 ('addresses','Чтобы добавить объект, откройте форму адреса. Уточните проект и город, заполните адрес и проверьте его перед сохранением.'),
 ('rates','Откройте форму ставки. Выберите проект и должность, проверьте сумму и срок действия перед сохранением.'),
 ('candidates','Откройте анкету, выберите проект, заполните ФИО и контакты. Перед сохранением сверьте номер телефона, чтобы не создать дубликат.'),
 ('contracts','Выберите шаблон договора и заполните поля. Проверьте реквизиты перед созданием документа.'),
 ('knowledge','Добавьте материал. Дайте ему понятный заголовок, разбейте инструкцию на разделы и проверьте текст перед сохранением.'),
 ('vacancies','Откройте форму для нового проекта. Укажите условия вакансии и сверьте оплату с графиком перед сохранением.')
) s(page,guide) where t.id='section-'||s.page;

create function public.portal_training(op text,payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 me uuid := public.portal_current_user_id();
 actor text;
 cid text := payload->>'id';
 c public.training_courses;
 st jsonb := payload->'state';
 result jsonb;
begin
 select role::text into actor from public.portal_users where id=me and is_active;
 if actor is null then raise exception 'no session'; end if;
 if op='load' then
  select jsonb_agg(t.spec || jsonb_build_object('id',t.id,'version',t.version,
   'steps',(select jsonb_agg(step order by pos) from jsonb_array_elements(t.spec->'steps') with ordinality s(step,pos)
     where (coalesce(step->>'page','')='' or public.portal_can_view_section(step->>'page'))
     and (coalesce(step->>'edit','')='' or public.portal_can_edit_section(step->>'edit'))),
   'state',p.state) order by t.id)
  into result from public.training_courses t left join public.training_progress p on p.course=t.id and p.learner=me
  where (t.spec->>'enabled')::boolean and (t.spec->'roles'='[]'::jsonb or t.spec->'roles' ? actor)
    and (coalesce(t.spec->>'page','')='' or public.portal_can_view_section(t.spec->>'page'));
  return coalesce(result,'[]'::jsonb);
 elsif op='save' then
  select * into strict c from public.training_courses where id=cid and version=(payload->>'version')::int
   and (spec->>'enabled')::boolean and (spec->'roles'='[]'::jsonb or spec->'roles' ? actor)
   and (coalesce(spec->>'page','')='' or public.portal_can_view_section(spec->>'page'));
  if not coalesce(jsonb_typeof(st)='object' and st->>'status' in ('active','later','done','skip')
    and (st->>'percent')::integer between 0 and 100 and jsonb_typeof(st->'seen')='array'
    and jsonb_typeof(st->'percent')='number' and jsonb_typeof(st->'index')='number'
    and coalesce(jsonb_typeof(st->'route'),'array')='array'
    and coalesce(jsonb_typeof(st->'errors'),'array')='array'
    and coalesce(jsonb_typeof(st->'seconds'),'number')='number'
    and coalesce(jsonb_typeof(st->'skipped'),'number')='number'
    and (st->>'index')::integer >= 0 and octet_length(st::text)<100000
    and (not coalesce((c.spec->>'required')::boolean,false) or st->>'status'<>'skip'),false)
    then raise exception 'invalid state'; end if;
  insert into public.training_progress values(me,cid,c.version,st)
   on conflict (learner,course) do update set version=excluded.version,state=excluded.state;
  return 'true';
 end if;
 if not public.portal_can_view_section('users') or actor not in ('admin','head') then raise exception 'forbidden'; end if;
 if op='report' then
  select jsonb_agg(jsonb_build_object('user',u.id,'name',u.full_name,'role',u.role,'department',d.department,
   'title',t.spec->>'title','page',t.spec->>'page','id',t.id,'state',p.state) order by u.full_name,t.id)
   into result from public.portal_users u cross join public.training_courses t
   left join public.training_progress p on p.learner=u.id and p.course=t.id and p.version=t.version
   left join public.training_departments d on d.learner=u.id
   where u.is_active and (t.spec->>'enabled')::boolean and (t.spec->'roles'='[]'::jsonb or t.spec->'roles' ? u.role::text)
    and (coalesce(t.spec->>'page','')='' or exists(select from public.portal_section_permissions a
      where a.role=u.role and a.section=t.spec->>'page' and a.project is null and a.can_view and a.visible));
  return coalesce(result,'[]'::jsonb);
 end if;
 if actor<>'admin' or not public.portal_can_edit_section('users') then raise exception 'forbidden'; end if;
 if op='list' then
  return (select jsonb_agg(spec||jsonb_build_object('id',id,'version',version) order by id) from public.training_courses);
 elsif op='publish' then
  if not coalesce(jsonb_array_length(payload->'steps') between 1 and 100 and jsonb_typeof(payload->'roles')='array'
    and jsonb_typeof(payload->'enabled')='boolean' and octet_length(payload::text)<100000,false)
    then raise exception 'invalid course'; end if;
  insert into public.training_courses as t(id,spec) values(cid,payload-'id'-'version'-'state')
   on conflict(id) do update set version=t.version+1,spec=excluded.spec where t.version=(payload->>'version')::int;
  if not found then raise exception 'version conflict'; end if;
 elsif op='reset' then
  delete from public.training_progress where course=cid and learner=(payload->>'user')::uuid;
 elsif op='department' then
  insert into public.training_departments values((payload->>'user')::uuid,left(payload->>'department',100))
   on conflict(learner) do update set department=excluded.department;
 else raise exception 'unknown operation'; end if;
 return 'true';
end $$;
revoke all on function public.portal_training(text,jsonb) from public,anon;
grant execute on function public.portal_training(text,jsonb) to authenticated;
