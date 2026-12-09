import { paragraphs } from "./knowledgeModel";
export const INTERVIEW_FIELDS = [
 ["recruiter","Имя рекрутера"],["candidate","Имя кандидата"],["fullName","ФИО кандидата"],["phone","Телефон"],["city","Город"],["area","Район / метро"],["position","Должность"],["schedule","Желаемый график"],["address","Адрес работы"],["callback","Время перезвона"],["interview","Дата и время собеседования"],["hourRate","Ставка, ₽/ч"],["shifts","Смен в месяц"],["monthly","Доход, ₽/месяц"],["average","Средний доход за заказ (если применимо)"],["shiftIncome","Доход за смену"],["documentsDue","Дата готовности документов"],["patentPosition","Должность в патенте (для уточнения)"],["legalEntity","Юридическое лицо"],["shiftHours","Часов в смене"],["weekIncome","Доход, ₽/неделя"],["payrollBanks","Банки для выплат"]
] as const;
export type FieldKey = typeof INTERVIEW_FIELDS[number][0];
export type InterviewValues = Partial<Record<FieldKey,string>>;
type Section = { title:string; lines:string[] };
const HEADINGS=/^(?:[🔹📋🗣💰🕒✍️✅📜💼📌📞🔉🧾💬\s:—–-]+)?(?:приветствие|вступление|первичная верификация|уточнение опыта работы(?: в самокат)?|проверка предыдущего опыта|выявление потребности кандидата|ориентируем кандидата по потребности|презентация вакансии|презентуем вакансию|рассказываем условия|сейчас расскажу об условиях работы|по обязанностям|период и график работы \(вахта\)|периодичность выплат|режим работы|обучение|бонусы|нерезиденты|резиденты|условия работы|условия и доход|условия и оплата|условия выдачи транспорта|оплата и расчёт|оплата|график работы|график|уточнение предпочтений по графику|обязанности|оформление|документы|анкетирование|заполнение анкеты(?: и проверка требований)?|проверка понимания|приглашение на оформление|приглашение на собеседование|завершение|возражения|отработка возражений|обрабатываем возражения кандидатов|мед\.?\s*книжка и оформление(?: по)? гпх)(?:[🔹📋🗣💰🕒✍️✅📜💼📌📞🔉🧾💬👋\s:—–-]*)$/iu;
export function scriptSections(body:string):Section[]{
 const result:Section[]=[];let current:Section={title:"Начало разговора",lines:[]};let hasHeading=false;
 for(const line of paragraphs(body)){
   if(line.length<100&&HEADINGS.test(line)){if(current.lines.length||hasHeading)result.push(current);current={title:line,lines:[]};hasHeading=true;}
   else current.lines.push(line);
 }
 if(current.lines.length||hasHeading||!result.length)result.push(current);
 return result;
}
const slot=(key:FieldKey,original:string,v:InterviewValues)=>v[key]?.trim()||original;
/** Only contextual tokens, never global replacements of names or arbitrary underscores. */
export function personalize(line:string,v:InterviewValues):string{
 const s=(key:FieldKey,original:string)=>slot(key,original,v);
 return line
 .replace(/(меня зовут\s*)(\[имя\]|\[ваше имя\]|[.…]{2,}|_{3,})|\[ваше имя\]|\[имя кандидата\]|\[имя\]|имя\s*\(если\s+(?:известно|знаем)\)|(?<![\p{L}])имя(?=\s*,)/giu,(m,p,t)=>{
    if(p&&t)return p+s("recruiter",t)+(v.recruiter?.trim()&&/[.…]/.test(t)?" ":"");
    return /^\[ваше имя\]$/iu.test(m)?s("recruiter",m):s("candidate",m);
 })
 .replace(/(перезвоню\s+в\s*)(_{3,})/giu,(_m,p,t)=>p+s("callback",t))
 .replace(/(по адресам\s*)(_{3,})/giu,(_m,p,t)=>p+s("address",t))
 .replace(/(при графике\s*)(_{3,})/giu,(_m,p,t)=>p+s("schedule",t))
 .replace(/(_{3,})(\s*смен в месяц)/giu,(_m,t,p)=>s("shifts",t)+p)
 .replace(/(_{3,})(\s*руб\/час)/giu,(_m,t,p)=>s("hourRate",t)+p)
 .replace(/(_{3,})(\s*руб в месяц)/giu,(_m,t,p)=>s("monthly",t)+p)
 .replace(/(в среднем\s*)(\[сумма\])/giu,(_m,p,t)=>p+s("average",t))
 .replace(/(за смену примерно\s*)(\[сумма\])/giu,(_m,p,t)=>p+s("shiftIncome",t))
 .replace(/(до\s*)(_{3,})(\s*вы сделаете документы)/giu,(_m,p,t,z)=>p+s("documentsDue",t)+z)
 .replace(/(в среднем за смену\s*)([.…]{1,}|_{3,})/giu,(_m,p,t)=>p+(v.shiftIncome?.trim()? " "+v.shiftIncome.trim()+" ₽":t))
 .replace(/(в среднем в месяц\s*)([.…]{1,}|_{3,})/giu,(_m,p,t)=>p+(v.monthly?.trim()? " "+v.monthly.trim()+" ₽. ":t))
 .replace(/\[(ставка за час|доход за смену|доход за неделю|доход за месяц|юрлицо|часов в смене|банки)\]/giu,(m,k)=>s(({"ставка за час":"hourRate","доход за смену":"shiftIncome","доход за неделю":"weekIncome","доход за месяц":"monthly","юрлицо":"legalEntity","часов в смене":"shiftHours","банки":"payrollBanks"} as Record<string,FieldKey>)[k.toLowerCase()],m))
 .replace(/\[название должности\]/giu,m=>s("patentPosition",m))
 .replace(/\[(город|район|должность|телефон|фио|дата и время собеседования|график|адрес)\]/giu,(m,k)=>s(({город:"city",район:"area",должность:"position",телефон:"phone",фио:"fullName","дата и время собеседования":"interview",график:"schedule",адрес:"address"} as Record<string,FieldKey>)[k.toLowerCase()],m));
}
