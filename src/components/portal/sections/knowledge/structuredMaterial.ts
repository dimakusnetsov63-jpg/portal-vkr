import { paragraphs, type Material } from "./knowledgeModel";

export type ReadingSection = { title: string; heading: string | null; lines: string[] };
export const CATEGORY_DETAILS: Record<string,{intro:string;part:string;action:string}> = {
 scripts:{intro:"Рабочие сценарии по проектам",part:"Этапы",action:"Открыть скрипт"},
 objections:{intro:"Поиск аргументов и ответов",part:"Темы возражений",action:"Открыть справочник"},
 messages:{intro:"Сообщения по ситуациям и проектам",part:"Шаблоны и ситуации",action:"Открыть шаблоны"},
 documents:{intro:"Перечни, оформление и образцы",part:"Разделы документов",action:"Открыть документы"},
 rules:{intro:"Инструкции и рабочие процессы",part:"Разделы регламента",action:"Читать регламент"},
 training:{intro:"Обучение и развитие сотрудника",part:"Модули обучения",action:"Открыть обучение"},
 reference:{intro:"Инструменты и полезные ссылки",part:"Справочная информация",action:"Открыть справочник"},
};
export function materialCount(n:number):string {
 const end=n%10, tens=n%100;
 return n+" "+(tens>=11&&tens<=14?"материалов":end===1?"материал":end>=2&&end<=4?"материала":"материалов");
}
const clean=(line:string)=>line.replace(/^\uFEFF/,"").replace(/^[\p{Extended_Pictographic}\uFE0F\s]+/u,"").replace(/[\p{Extended_Pictographic}\uFE0F\s:]+$/u,"").replace(/\s+/g," ").trim();
const upper=(s:string)=>s.length>=5&&s===s.toUpperCase()&&/[А-ЯЁ]{3}/u.test(s);
function isHeading(line:string, category:string, title:string):boolean {
 const s=clean(line);
 if(!s||s.length>170||/^https?:\/\//i.test(s)||/^(?:[-*•▪●]|\[)/u.test(s))return false;
 if(/^📎\s/u.test(line))return true;
 if(category==="objections"){
  return /^(?:работа с возражениями|базовый алгоритм проработки возражений|ключевые моменты успешной презентации вакансии|работа с возражениями строится по следующей формуле|приемы эффективной работы с возражениями|методы отработки возражений|как подаются аргументы)$/iu.test(s)
   || (upper(s)&&/^(?:нужны|не подходит|не подход|не хочет|не устраивает|хочет|есть|нет|низк|плохие|выгоды|рассматривает|боится|смущает|незаконность|сомневается|далеко|дорого|долго|не готов|не верит|не уверен|работает|нашел|нашёл|нету)/iu.test(s));
 }
 if(category==="messages"){
  return /^(?:кандидат самостоятельно оставил отклик|подтверждение\s+явки|если было запланировано видеособеседование|резюме кандидата мы нашли|напоминание о подписании договора|сообщение кандидату после подписания договора|инструкция по написанию смс-сообщения|примеры шаблонов смс-сообщений по проектам|запрос документов)/iu.test(s)
   || /^(?:самокат|мастер деливери|милти|кранчи дрим|кранче дрим|донатскофе|купер|сбермаркет|газпром|ростикс|бургер кинг|burger king|яндекс\s*лавка|далли|dalli|лента|х5|впрок|додо пицца|джой пицца)\s*\([^)]{2,110}\)$/iu.test(s)
   || /^(?:РФ|Беларусь|Армения|Казахстан|Киргизия|Украина|ЛНР\/ДНР|ЛНР|ДНР|Узбекистан|Таджикистан|Азербайджан|Молдова|РВП|ВНЖ|РВПО)$/iu.test(s);
 }
 if(category==="documents"){
  if(/образцы документов/iu.test(title))return /^образцы документов$/iu.test(s);
  return /^(?:документы для трудоустройства|РФ|Беларусь|Армения|Казахстан|Киргизия|Украина|ЛНР|ДНР|Узбекистан|Таджикистан|Азербайджан|Молдова|Индия|Яндекс Лавка|РВПО|Авто Курьер|Медицинская Книжка|ВАЖНО|РВП\/ВНЖ.*|статьи УК РФ.*)$/iu.test(s)
   || (upper(s)&&s.length<80&&/документ|патент|оформлен|регистрац|гражданств/iu.test(s));
 }
 if(category==="training"){
  return /^(?:\d+\s*[–—-]\s*\d+\s+недел[ьиь].*|цели на испытательный срок|ежедневные цели рекрутера|ежемесячные цели|рабочий день рекрутера|основные ежедневные задачи каждого рекрутера|инструменты для качественного проведения интервью|дополнительные задачи рекрутера|рекомендации по работе с воронкой|критерии успешного прохождения ИС|этапы бизнес-процессов ВКР|перерывы в рабочее время|как установить (?:рабочий )?фильтр.*|как использовать таблицу потребности|в каких случаях рекрутер может обратиться к отделу маркетинга|ежедневный отчет сотрудника.*)$/iu.test(s)
    || /^(?:🎯|🔍|📂|🤝|✅)\s*(?:цель|задачи|проекты|зоны роста|инструменты|полезные файлы|поддержка|итоги|критерии)/iu.test(line);
 }
 if(category==="rules"){
  if(/^📌\s*Вопрос:/iu.test(line))return true;
  if(/^(?:\d+\.\s*(?:общие положения|зоны ответственности|переориентирование|общий алгоритм|процедура согласования|действия при ошибке|обязательные поля|соотношение статусов|введение|быстрый старт|создания заявки|пример создания заявки|работа с заявкой|не знаю|ключевые правила))/iu.test(s))return true;
  return /^(?:рекрутер|менеджер по подбору|ответственный за Битрикс|ведущий рекрутер|все сотрудники обязаны|роли и зоны ответственности|цель|показатели воронки|приглашен на собеседование\/\s*оформление к менеджеру|основные метрики по оценке эффективности|задачи по обработке данного подрядчика|правила обработки и распределения обращений|рекомендации.*для повышения эффективности|кто и когда обрабатывает данного подрядчика|распределение по ответственным за|источники|коммуникация|поля для заполнения в Лиде|таблица работы с дублями|причины СО и работа с ними|причины отказов и работа с ними|правила работы при обзвоне кандидатов|как называть курьеров\?|всё, что касается работы курьера|в рекламных объявлениях)$/iu.test(s)
   || /^как работать с показателем/iu.test(s);
 }
 return /^(?:содержимое папки|разделы калькулятора|файлы и папки)$/iu.test(s);
}

/** Every non-empty source line is kept in its original order, either as a heading or body. */
export function structuredSections(material:Pick<Material,"title"|"category"|"body">):ReadingSection[]{
 const lines=paragraphs(material.body);
 const result:ReadingSection[]=[];
 let part:ReadingSection={title:"Общая информация",heading:null,lines:[]};
 const flush=()=>{if(part.heading!==null||part.lines.length)result.push(part);};
 for(const line of lines){
  if(isHeading(line,material.category,material.title)){
   flush();part={title:line.replace(/^📎\s*/u,""),heading:line,lines:[]};
  }else if(part.lines.length>=36&&material.category!=="messages"){
   const prior=part.title;flush();part={title:prior.replace(/ · продолжение$/u,"")+" · продолжение",heading:null,lines:[line]};
  }else part.lines.push(line);
 }
 flush();return result;
}
export function normalizedText(s:string){return s.toLowerCase().replace(/ё/g,"е").replace(/\s+/g," ").trim();}
export function sectionMatches(section:ReadingSection,query:string){
 const haystack=normalizedText([section.title,...section.lines].join(" "));
 return normalizedText(query).split(" ").filter(Boolean).every(term=>haystack.includes(term));
}
export type LineKind="text"|"bullet"|"warning"|"example"|"subhead"|"question"|"answer"|"forbidden"|"allowed"|"link";
export function lineKind(line:string):LineKind{
 if(/^Нельзя:/iu.test(line))return "forbidden";
 if(/^Можно:/iu.test(line))return "allowed";
 if(/^https:\/\/\S+$/iu.test(line))return "link";
 if(/^(?:📌\s*)?Вопрос:/iu.test(line))return "question";
 if(/^(?:✅\s*)?Ответ:/iu.test(line))return "answer";
 if(/^(?:❗|⚠️?|ВНИМАНИЕ\b|ВАЖНО[:!]|ОБЯЗАТЕЛЬНО\b)/iu.test(line))return "warning";
 if(/^(?:✅|❌|📌|Пример:|Например:)/iu.test(line))return "example";
 if(/^(?:[-*•▪●]|\d+[.)])\s*/u.test(line))return "bullet";
 const s=clean(line);
 if(s.length<110&&s.length>3&&(upper(s)||/^(?:условия|обязанности|преимущества|мы предлагаем|цель|задачи|проекты|поддержка и встречи|итоги.*|срок выполнения)$/iu.test(s)))return "subhead";
 return "text";
}
