"use client";
import {useMemo,useState} from "react";
import {Button} from "@/components/portal/ui/Button";
import {Icon} from "@/components/portal/ui/Icon";
import {INTERVIEW_FIELDS,personalize,scriptSections,type InterviewValues,type FieldKey} from "./scriptModel";
import type {Material} from "./knowledgeModel";
import {readParts,plainBody,nodeText} from "./richMaterial";
import {RichContent} from "./RichContent";
import styles from "./ScriptWorkspace.module.css";

export function ScriptWorkspace({material,recruiterName,onCopy,autoValues,liveOffer}:{material:Material;recruiterName:string;onCopy:(text:string)=>Promise<void>;autoValues?:InterviewValues;liveOffer?:string}){
 const [manualValues,setValues]=useState<InterviewValues>({recruiter:recruiterName});
 const values={...manualValues,...autoValues};
 const isAuto=(key:FieldKey)=>!!autoValues&&Object.prototype.hasOwnProperty.call(autoValues,key);
 const [notes,setNotes]=useState("");
 const [extras,setExtras]=useState<{label:string;value:string}[]>([]);
 const [expanded,setExpanded]=useState(false);
 const [mode,setMode]=useState<"all"|"step"|"original">("all");
 const [step,setStep]=useState(0);
 const [done,setDone]=useState<number[]>([]);
 const [query,setQuery]=useState("");
 const parts=useMemo(()=>readParts(material.body),[material.body]);
 const sections=useMemo(()=>parts?.map(p=>({title:p.title,lines:nodeText(p.doc).split("\n")}))??scriptSections(material.body),[parts,material.body]);
 const shown=mode==="step"?[{...sections[step],index:step}]:sections.map((s,index)=>({...s,index}));
 const filled=INTERVIEW_FIELDS.filter(([key])=>values[key]?.trim()).length;
 function setField(key:FieldKey,value:string){if(isAuto(key))return;setValues(prev=>({...prev,[key]:value}));}
 function reset(){setValues(prev=>({recruiter:prev.recruiter??recruiterName}));setNotes("");setExtras([]);setStep(0);setDone([]);setQuery("");}
 function summary(){return [material.project||"Общий сценарий",...INTERVIEW_FIELDS.filter(([key])=>values[key]?.trim()).map(([key,label])=>label+": "+values[key]),...extras.filter(x=>x.label.trim()&&x.value.trim()).map(x=>x.label+": "+x.value),notes.trim()?"Заметки: "+notes:""].filter(Boolean).join("\n");}
 function toggle(index:number){setDone(old=>old.includes(index)?old.filter(x=>x!==index):[...old,index]);}
 return <div className={styles.workspace}>
 <section className={styles.form}><div className={styles.top}><div><span className={styles.eyebrow}>РАБОЧИЙ РЕЖИМ</span><h3>Карточка телефонного интервью</h3><p>Заполняйте поля во время разговора. Известные переменные подставляются в скрипт.</p></div><Button size="sm" onClick={reset}>Новый кандидат</Button></div>
 <div className={styles.fields}>{INTERVIEW_FIELDS.slice(0,8).map(([key,label])=><label key={key}>{key==="schedule"&&isAuto(key)?"График по тарифу":label}<input type={key==="phone"?"tel":"text"} readOnly={isAuto(key)} title={isAuto(key)?"Из выбранного тарифа портала":undefined} value={values[key]??""} placeholder={label} onChange={e=>setField(key,e.target.value)} autoComplete="off"/></label>)}</div>
 <button type="button" className={styles.expand} aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}><Icon name="chevron" size={16}/> {expanded?"Скрыть дополнительные поля":"Дополнительные данные, оплата и время встречи"}</button>
 {expanded&&<><div className={styles.fields}>{INTERVIEW_FIELDS.slice(8).map(([key,label])=><label key={key}>{label}<input readOnly={isAuto(key)} title={isAuto(key)?"Из выбранного тарифа портала":undefined} value={values[key]??""} placeholder={label} onChange={e=>setField(key,e.target.value)} autoComplete="off"/></label>)}</div><p className={styles.note}>{autoValues?"Поля из выбранного тарифа заполняются автоматически. Для изменения выберите другой тариф выше.":"Суммы и условия вводятся вручную после проверки действующих ставок."} Должность в патенте уточняется у ответственного специалиста.</p>
 {extras.map((x,i)=><div className={styles.extra} key={i}><input aria-label="Название поля" placeholder="Название поля" value={x.label} onChange={e=>setExtras(old=>old.map((a,j)=>j===i?{...a,label:e.target.value}:a))}/><input aria-label="Значение поля" placeholder="Значение" value={x.value} onChange={e=>setExtras(old=>old.map((a,j)=>j===i?{...a,value:e.target.value}:a))}/><Button size="sm" aria-label="Удалить поле" onClick={()=>setExtras(old=>old.filter((_,j)=>i!==j))}><Icon name="x" size={14}/></Button></div>)}
 <Button size="sm" onClick={()=>setExtras(old=>[...old,{label:"",value:""}])}><Icon name="plus" size={14}/>Своё поле</Button></>}
 <label className={styles.notes}>Заметки по разговору<textarea rows={2} placeholder="Пожелания кандидата, договорённости, следующие шаги…" value={notes} onChange={e=>setNotes(e.target.value)}/></label>
 <div className={styles.top}><span className={styles.note}>Заполнено {filled} из {INTERVIEW_FIELDS.length}. Данные только в текущем интервью. При переключении скрипта или уходе со страницы они сбрасываются. В CRM и шаблоне не сохраняются.</span><Button size="sm" onClick={()=>void onCopy(summary())}>Копировать анкету</Button></div>
 </section>
 {liveOffer&&<section className={styles.form}><div className={styles.top}><div><span className={styles.eyebrow}>ДАННЫЕ ИЗ СТАВОК ПОРТАЛА</span><h3>Условия для озвучивания кандидату</h3></div><Button size="sm" onClick={()=>void onCopy(liveOffer)}>Копировать условия</Button></div><div className={styles.original}>{liveOffer}</div><p className={styles.note}>Расчётный доход по выбранному тарифу, не гарантия выплаты. Если исходный скрипт содержит другие фиксированные суммы или условия, сверяйте их перед озвучиванием. Неизвестные значения не подставляются.</p></section>}
 <div className={styles.top}><div><span className={styles.eyebrow}>СЦЕНАРИЙ РАЗГОВОРА</span><h3>Этапы интервью</h3></div><div className={styles.modes}>{([["all","Весь скрипт"],["step","По этапам"],["original","Оригинал"]] as const).map(([id,label])=><button key={id} type="button" aria-pressed={mode===id} className={mode===id?styles.active:""} onClick={()=>{setMode(id);setQuery("");}}>{label}</button>)}</div></div>
 {mode==="original"?<><div className={styles.original}>{parts?parts.map((p,i)=><section key={i}><h3>{p.title}</h3><RichContent doc={p.doc}/></section>):material.body.replace(/\u000b/g,"\n")}</div><Button onClick={()=>void onCopy(plainBody(material.body))}>Копировать оригинал</Button></>:<>
 <div className={styles.progress}><span>Пройдено этапов: {done.length} / {sections.length}</span><progress value={done.length} max={sections.length}/></div>
 <div className={styles.top}><label className={styles.select}>Перейти к этапу<select value={step} onChange={e=>{setStep(Number(e.target.value));setMode("step");setQuery("");}}>{sections.map((s,i)=><option key={i} value={i}>{i+1}. {s.title}</option>)}</select></label><Button size="sm" onClick={()=>void onCopy([liveOffer?("Актуальные условия по тарифу портала (проверьте исходные условия ниже):\n"+liveOffer):"",sections.map(s=>[s.title,...s.lines.map(l=>personalize(l,values))].join("\n")).join("\n\n")].filter(Boolean).join("\n\n"))}>Копировать скрипт</Button></div>
 <label className={styles.search}><Icon name="search" size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Найти фразу в сценарии…" aria-label="Поиск по сценарию"/></label>
 {shown.map(s=>{const ls=s.lines.map(l=>personalize(l,values));const visible=query.trim()?ls.filter(l=>l.toLowerCase().includes(query.trim().toLowerCase())):ls;if(!visible.length&&query.trim())return null;return <section className={styles.stage} key={s.index}><div className={styles.stageHead}><span className={styles.number}>{String(s.index+1).padStart(2,"0")}</span><div><h4>{s.title}</h4><small>{visible.length} фрагментов</small></div><label className={styles.done}><input type="checkbox" checked={done.includes(s.index)} onChange={()=>toggle(s.index)}/>Пройдено</label></div>
 <div className={styles.stageBody}>{parts&&!query.trim()?<RichContent doc={parts[s.index].doc} transform={line=>personalize(line,values)}/>:visible.map((line,i)=><div className={/^(?:📌|❌|✅|▪|●|\(если|если |запрашиваем|переориентируем|уточняем|ориентируем|в лиде|обязательно)/iu.test(line)?styles.instruction:styles.line} key={i}>{line}</div>)}</div><div className={styles.stageFoot}><Button size="sm" onClick={()=>void onCopy(visible.join("\n"))}>Копировать этап</Button></div></section>})}
 {mode==="step"&&<div className={styles.top}><Button disabled={step===0} onClick={()=>{setStep(n=>n-1);setQuery("");}}>Назад</Button><span>Этап {step+1} из {sections.length}</span><Button variant="primary" disabled={step===sections.length-1} onClick={()=>{setDone(old=>old.includes(step)?old:[...old,step]);setStep(n=>n+1);setQuery("");}}>Далее</Button></div>}
 </>}
 <p className={styles.note}>Текст взят из исходного скрипта. Проверяйте условия, особенно архивные версии и правила оформления. Анкета не принимает решений о допуске кандидата.</p>
 </div>;
}
