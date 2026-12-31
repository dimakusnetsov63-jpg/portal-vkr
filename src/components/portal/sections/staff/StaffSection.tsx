"use client";
import {useEffect,useMemo,useState} from "react";
import {usePortal} from "@/components/portal/context/PortalContext";
import {PageHead} from "@/components/portal/ui/PageHead";
import {Button} from "@/components/portal/ui/Button";
import {createClient} from "@/lib/supabase/client";
import {capacity,isLeadership,isLeadershipRole,normalizeRosterRow,daysInMonth,GROUPS,monthKey,monthLabel,rosterJson,rosterRows,shiftMonth,sourceMetrics,weekday,working,type Employee,type Month,type RosterRow,type Group} from "./staffModel";
import styles from "./StaffSection.module.css";
const wd=["Вс","Пн","Вт","Ср","Чт","Пт","Сб"];
const number=(n:number)=>n.toLocaleString("ru-RU",{maximumFractionDigits:2});
const keyFor=(name:string)=>name.toLowerCase().replace(/ё/g,"е").replace(/\s+/g," ").trim();
const shiftCodes=["","1","0,5","ОТ","БС","БЛ","БО","УВ","СВ","1-й день обучения"];
type ContactDraft=Pick<Employee,"employee_key"|"full_name"|"phone"|"email"|"telegram"|"projects">;
type OperationsRow = RosterRow & { parents: string[]; projects: string[] };
function operationsFor(current?: Month): OperationsRow[] {
 const data = (current as (Month & {operations_roster?: unknown}) | undefined)?.operations_roster;
 return Array.isArray(data) ? data : [];
}
export function StaffSection(){
 const {canEdit,pushToast}=usePortal();const editAllowed=canEdit("staff");
 const [month,setMonth]=useState(monthKey);
 const [months,setMonths]=useState<Month[]>([]);
 const [contacts,setContacts]=useState<Employee[]>([]);
 const [loading,setLoading]=useState(true);const [error,setError]=useState("");
 const [reload,setReload]=useState(0);
 const [tab,setTab]=useState<"schedule"|"contacts"|"operations">("schedule");
 const operations = tab === "operations";
 const [query,setQuery]=useState("");const [group,setGroup]=useState("");
 const [draft,setDraft]=useState<RosterRow[]|null>(null);
 const [quota,setQuota]=useState<{recruiter_quota:number;manager_quota:number;reserve:number}|null>(null);
 const [busy,setBusy]=useState(false);
 const [person,setPerson]=useState<string|null>(null);
 const [contactDraft,setContactDraft]=useState<ContactDraft|null>(null);
 const [day,setDay]=useState(0);
 const [addName,setAddName]=useState("");const [addRole,setAddRole]=useState("");const [addHours,setAddHours]=useState("");const [addGroup,setAddGroup]=useState<Group>("recruitment");
 const [addQuota,setAddQuota]=useState<RosterRow["quota"]>("none");
 useEffect(()=>{let cancelled=false;async function load(){setLoading(true);setError("");try{const db=createClient();const [a,b]=await Promise.all([db.from("staff_schedule_months").select("*").eq("month",month).maybeSingle(),db.from("staff_directory").select("*").order("employee_key")]);if(a.error||b.error)throw new Error("Не удалось загрузить график и контакты");if(!cancelled){setMonths(a.data?[a.data]:[]);setContacts(b.data);}}catch(e){if(!cancelled)setError(e instanceof Error?e.message:"Ошибка загрузки");}finally{if(!cancelled)setLoading(false);}}void load();return()=>{cancelled=true;};},[reload,month]);
 const current=months.find(m=>m.month===month);
 const team = useMemo(()=>operationsFor(current),[current]);
 const rows = useMemo(()=>draft ?? (operations ? team : current ? rosterRows(current.roster) : []),[draft,operations,team,current]);
 const byKey=useMemo(()=>new Map(contacts.map(c=>[c.employee_key,c])),[contacts]);
 const count=daysInMonth(month);
 const dates=Array.from({length:count},(_,i)=>i);
 const legacy=month==="2026-01-01";
 const historical=month<"2026-11-01"&&Boolean(current?.source_url);
 const settings=quota??{recruiter_quota:current?.recruiter_quota??50,manager_quota:current?.manager_quota??10,reserve:current?.reserve??70};
 const data=dates.map(i=>capacity(rows,i,settings));
 const visible=rows.filter(r=>(!group||r.group===group)&&[r.name,r.role,...(byKey.get(r.key)?.projects??[])].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
 const selected=person?rows.find(r=>r.key===person):undefined;
 const contact=person?byKey.get(person):undefined;
 const selectedDay=Math.min(day,count-1);
 const dayWorkers=rows.filter(r=>working(r.days[selectedDay]??"",legacy)).length;
 const today=monthKey()===month?new Date().getDate():0;
 function navigate(next:string){if(draft&&!window.confirm("Несохранённые изменения будут сброшены. Продолжить?"))return;setDraft(null);setQuota(null);setPerson(null);setContactDraft(null);setDay(0);setMonth(next);}
 function edit(){if(!editAllowed||!current||historical)return;setDraft(rows.map(r=>({...r,days:[...r.days]})));setQuota(settings);}
 function updateCell(index:number,day:number,value:string){setDraft(old=>old?.map((r,i)=>i===index?{...r,days:r.days.map((v,j)=>j===day?value:v)}:r)??null);}
 async function save(){if(!editAllowed||!current||!draft||busy)return;setBusy(true);try{const db=createClient();const r=await db.from("staff_schedule_months").update(operations ? ({operations_roster:draft} as unknown as Partial<Month>) : {roster:rosterJson(draft),...settings}).eq("month",month).eq("updated_at",current.updated_at).select().maybeSingle();if(r.error||!r.data)throw new Error("График изменён другим сотрудником или не удалось сохранить. Обновите данные.");setMonths(old=>old.map(m=>m.month===month?r.data!:m));setDraft(null);setQuota(null);pushToast("График сохранён");}catch(e){pushToast(e instanceof Error?e.message:"Не удалось сохранить","error");}finally{setBusy(false);}}
 async function createMonth(){if(!editAllowed||current||busy)return;setBusy(true);try{const db=createClient();const previousResult=await db.from("staff_schedule_months").select("*").lt("month",month).order("month",{ascending:false}).limit(1).maybeSingle();if(previousResult.error)throw previousResult.error;const previous=previousResult.data;const blank=(previous?rosterRows(previous.roster):[]).map(r=>({key:r.key,name:r.name,role:r.role,hours:r.hours,group:r.group,quota:r.quota,days:Array<string>(count).fill("")}));const r=await db.from("staff_schedule_months").insert({month,roster:rosterJson(blank),recruiter_quota:previous?.recruiter_quota??50,manager_quota:previous?.manager_quota??10,reserve:previous?.reserve??70}).select().single();if(r.error)throw r.error;setMonths(old=>[...old,r.data].sort((a,b)=>a.month.localeCompare(b.month)));setDraft(blank);pushToast("Месяц создан. Смены не заполнены.");}catch{pushToast("Не удалось создать месяц","error");}finally{setBusy(false);}}
 function addEmployee(){if(!draft||!addName.trim()||!addRole.trim())return;const existing=contacts.find(c=>c.full_name.trim().toLowerCase()===addName.trim().toLowerCase());const key=existing?.employee_key??keyFor(addName);if(rows.some(r=>r.key===key)){pushToast("Сотрудник уже есть в этом месяце","error");return;}setDraft([...draft,normalizeRosterRow({key,name:existing?.full_name??addName.trim(),role:addRole.trim(),hours:addHours.trim(),group:addGroup,quota:addQuota,days:Array<string>(count).fill("")})]);setAddName("");setAddRole("");setAddHours("");}
 function openPerson(key:string){setPerson(key);setContactDraft(null);}
 function startContact(){if(!person)return;setContactDraft({employee_key:person,full_name:contact?.full_name??selected?.name??"",phone:contact?.phone??"",email:contact?.email??"",telegram:contact?.telegram??"",projects:contact?.projects??team.find(r=>r.key===person)?.projects??[]});}
 async function saveContact(){if(!editAllowed||!contactDraft||!contactDraft.full_name.trim()||busy)return;setBusy(true);try{const db=createClient();const payload={...contactDraft,full_name:contactDraft.full_name.trim(),phone:contactDraft.phone.trim(),email:contactDraft.email.trim(),telegram:contactDraft.telegram.trim(),projects:contactDraft.projects.map(x=>x.trim()).filter(Boolean)};const r=contact?await db.from("staff_directory").update(payload).eq("employee_key",contact.employee_key).eq("updated_at",contact.updated_at).select().maybeSingle():await db.from("staff_directory").insert(payload).select().single();if(r.error||!r.data)throw Error("Не удалось сохранить или данные изменились");setContacts(old=>[...old.filter(c=>c.employee_key!==payload.employee_key),r.data!]);setContactDraft(null);pushToast("Контакты сохранены");}catch{pushToast("Не удалось сохранить контакты","error");}finally{setBusy(false);}}
 const total=data.reduce((n,x)=>n+x.total,0);
 const source= current?sourceMetrics(current.source_metrics):[];
 const archiveSource=historical||Boolean(current?.source_url);
 const summaryRows=(label:string,values:(number|string)[],key:string)=> <tr key={key} className={styles.summary}><th scope="row">{label}</th><td></td>{values.map((v,i)=><td key={i}>{typeof v==="number"?number(v):v}</td>)}<td>{values.every(v=>typeof v==="number")?number((values as number[]).reduce((a,b)=>a+b,0)):""}</td></tr>;
 const shownContacts=visible.map(r=>({r,c:byKey.get(r.key)})); 
 const projects = contact?.projects ?? team.find(r=>r.key===person)?.projects ?? [];
 const projectsFor = (row: OperationsRow)=>byKey.get(row.key)?.projects ?? row.projects;
 function branch(row: OperationsRow, path: string[]): React.ReactElement {
   const children = team.filter(child=>child.parents.includes(row.key) && !path.includes(child.key));
   return <li key={row.key} style={{padding:"5px 0 5px 14px",borderLeft:"1px solid #cbd5e1"}}>
    <button className={styles.personButton} onClick={()=>openPerson(row.key)}>{row.name}
     <small>{row.role} · {projectsFor(row).join(", ") || "Проекты не указаны"}</small>
    </button>
    {children.length>0 && <ul style={{listStyle:"none",paddingLeft:16}}>{children.map(child=>branch(child,[...path,child.key]))}</ul>}
   </li>;
 }
 return <><PageHead eyebrow="График и контакты">График смен, загрузка подразделений и рабочие контакты сотрудников.</PageHead>
 <div className={styles.workspace}>
 <div className={styles.header}><div><span className={styles.eyebrow}>КОМАНДА ВКР</span><h2>{monthLabel(month)}</h2><p>Календарь на месяц · группа подбора, реализация и другие сотрудники</p></div><div className={styles.actions}><Button size="sm" onClick={()=>navigate(shiftMonth(month,-1))}>←</Button><input aria-label="Месяц графика" type="month" value={month.slice(0,7)} onChange={e=>{if(e.target.value)navigate(e.target.value+"-01");}}/><Button size="sm" onClick={()=>navigate(shiftMonth(month,1))}>→</Button><Button size="sm" onClick={()=>navigate(monthKey())}>Текущий месяц</Button></div></div>
 <div className={styles.tabs}><button disabled={!!draft} aria-pressed={tab==="schedule"} className={tab==="schedule"?styles.active:""} onClick={()=>setTab("schedule")}>График</button><button disabled={!!draft} aria-pressed={tab==="contacts"} className={tab==="contacts"?styles.active:""} onClick={()=>setTab("contacts")}>Контакты и проекты</button><button disabled={!!draft} aria-pressed={operations} className={operations?styles.active:""} onClick={()=>{setTab("operations");setQuery("");}}>Отдел реализации</button></div>
 {loading?<p>Загрузка…</p>:error?<div className={styles.notice}>{error} <Button size="sm" onClick={()=>setReload(n=>n+1)}>Повторить</Button></div>:!current?<div className={styles.notice}>График на этот месяц ещё не создан. {editAllowed&&<Button disabled={busy} onClick={createMonth}>Создать месяц из предыдущего состава</Button>}</div>:operations ? !team.length ? <p className={styles.notice}>За этот месяц состав отдела реализации не загружен.</p> : <>
 <div className={styles.toolbar}>
  <label>Поиск<input data-guide="staff-search" placeholder="ФИО, должность, проект" value={query} onChange={e=>setQuery(e.target.value)}/></label>
  <strong>Сотрудников · {team.length}</strong>
  {editAllowed && !draft && <Button onClick={edit}>Редактировать график</Button>}
  {draft && <><Button disabled={busy} onClick={save}>Сохранить</Button><Button disabled={busy} onClick={()=>{setDraft(null);setQuota(null);}}>Отмена</Button></>}
 </div>
 <details className={styles.source}>
  <summary>Схема подчинённости и проекты</summary>
  <ul style={{listStyle:"none",paddingLeft:0}}>{team.filter(r=>!r.parents.length).map(root=>branch(root,[root.key]))}</ul>
 </details>
 <p className={styles.notice}>Выберите сотрудника, чтобы открыть контакты. Точка означает, что смена не заполнена.</p>
  <div className={styles.tableWrap}><table className={styles.table}><thead><tr><th className={styles.sticky}>Сотрудник / должность</th><th style={{minWidth:210}}>Проекты</th>{dates.map(i=><th key={i} className={(weekday(month,i+1)===0||weekday(month,i+1)===6?styles.weekend:"")+" "+(today===i+1?styles.today:"")}><button onClick={()=>setDay(i)} className={styles.dayButton}>{wd[weekday(month,i+1)]}<strong>{i+1}</strong></button></th>)}<th>Смен</th></tr></thead><tbody>
 {team.map((employee,index)=>{
   const row = rows[index];
   const assignments = projectsFor(employee);
   if(!row || ![row.name,row.role,...assignments].join(" ").toLowerCase().includes(query.trim().toLowerCase())) return null;
   return <tr key={row.key}>
    <th className={styles.sticky} scope="row"><button className={styles.personButton} onClick={()=>openPerson(row.key)}>{row.name}<small>{row.role}</small></button></th>
    <td style={{whiteSpace:"normal",minWidth:210}}>{assignments.join(", ") || "—"}</td>
    {dates.map(i=>{
     const value = row.days[i] || "";
     return <td key={i} className={working(value)?styles.work:value?styles.absence:styles.off}>
      {draft?<select aria-label={row.name+" "+(i+1)+" число"} value={value} onChange={e=>updateCell(index,i,e.target.value)}>{shiftCodes.map(code=><option key={code} value={code}>{code||"—"}</option>)}</select>:value||"·"}
     </td>;
    })}
    <td>{row.days.some(Boolean)?row.days.filter(v=>working(v)).length:"—"}</td>
   </tr>;
 })}
 </tbody></table></div>
 </> : <>
 <div className={styles.stats}>{[["Сотрудников",rows.length],["Всего на смене "+(selectedDay+1)+" числа",dayWorkers],["Рекрутеров / экв. смен",historical?"—":data[selectedDay].recruiters],["Лидов КЦ + МП",historical?"—":data[selectedDay].total],["Ёмкость месяца",historical?"—":total]].map(([label,v])=><div key={label}><span>{label}</span><strong>{typeof v==="number"?number(v):v}</strong></div>)}</div>
 <div className={styles.toolbar}><label>Поиск<input data-guide="staff-search" placeholder="ФИО, должность, проект" value={query} onChange={e=>setQuery(e.target.value)}/></label><label>Подразделение<select value={group} onChange={e=>setGroup(e.target.value)}><option value="">Все сотрудники</option>{GROUPS.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label><label>День<select value={selectedDay} onChange={e=>setDay(Number(e.target.value))}>{dates.map(i=><option key={i} value={i}>{i+1} {wd[weekday(month,i+1)]}</option>)}</select></label>{editAllowed&&tab==="schedule"&&!historical&&!draft&&<Button variant="primary" size="sm" onClick={edit}>Редактировать график</Button>}{draft&&<><Button variant="primary" disabled={busy} size="sm" onClick={save}>Сохранить график</Button><Button size="sm" onClick={()=>{setDraft(null);setQuota(null);}}>Отмена</Button></>}</div>
 {tab==="schedule"?<>
 <div className={styles.notice}>{historical?"Исторический график: сохранены исходные обозначения и итоговые строки. Изменения графика доступны для ноября, декабря и новых месяцев.":"Расчёт ёмкости по нормам месяца: "+settings.recruiter_quota+" лидов на смену рекрутера, "+settings.manager_quota+" на смену обычного МП, резерв "+settings.reserve+" лидов в день. Руководители, старшие и ведущие сотрудники не учитываются в ёмкости обработки лидов. ПЦ и другие специалисты учитываются только при назначенной норме."} {current.source_url&&<a href={current.source_url} target="_blank" rel="noopener noreferrer">Источник ↗</a>}</div>
 {draft&&<div className={styles.editPanel}><h3>Нормативы и состав</h3><div className={styles.toolbar}>{([["recruiter_quota","Лидов / рекрутер"],["manager_quota","Лидов / МП"],["reserve","Резерв КЦ"]] as const).map(([k,label])=><label key={k}>{label}<input type="number" min={0} max={k==="reserve"?10000:1000} value={settings[k]} onChange={e=>setQuota({...settings,[k]:Math.max(0,Math.min(k==="reserve"?10000:1000,Number(e.target.value)||0))})}/></label>)}</div><div className={styles.toolbar}><label>Сотрудник<input value={addName} onChange={e=>setAddName(e.target.value)} list="staff-names"/><datalist id="staff-names">{contacts.map(c=><option key={c.employee_key} value={c.full_name}/>)}</datalist></label><label>Должность<input value={addRole} onChange={e=>setAddRole(e.target.value)}/></label><label>Часы<input placeholder="8-20" value={addHours} onChange={e=>setAddHours(e.target.value)}/></label><label>Отдел<select value={isLeadershipRole(addRole)?"leadership":addGroup} disabled={isLeadershipRole(addRole)} onChange={e=>setAddGroup(e.target.value as Group)}>{GROUPS.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label><label>Норма<select value={addGroup==="leadership"||isLeadershipRole(addRole)?"none":addQuota} disabled={addGroup==="leadership"||isLeadershipRole(addRole)} onChange={e=>setAddQuota(e.target.value as RosterRow["quota"])}><option value="none">Не учитывается</option><option value="recruiter">Рекрутер</option><option value="manager">МП</option></select></label><Button size="sm" onClick={addEmployee}>Добавить</Button></div></div>}
 <div className={styles.legend}><span><i className={styles.work}/> Смена (1)</span><span><i className={styles.off}/> Нет отметки</span><span><i className={styles.absence}/> Прочие коды из источника</span><span>0,5 — половина смены</span></div>
 <div className={styles.tableWrap}><table className={styles.table}><thead><tr><th className={styles.sticky}>Сотрудник / должность</th><th>График</th>{dates.map(i=><th key={i} className={(weekday(month,i+1)===0||weekday(month,i+1)===6?styles.weekend:"")+" "+(today===i+1?styles.today:"")}><button onClick={()=>setDay(i)} className={styles.dayButton}>{wd[weekday(month,i+1)]}<strong>{i+1}</strong></button></th>)}<th>Смен</th></tr></thead><tbody>
 {GROUPS.map(([id,label])=>{const groupRows=visible.filter(r=>r.group===id);if(!groupRows.length)return null;return <GroupRows key={id} label={label} id={id} rows={groupRows} allRows={rows} count={count} legacy={legacy} draft={!!draft} today={today} month={month} onPerson={openPerson} onCell={updateCell} onRemove={i=>{if(window.confirm("Убрать сотрудника из этого месяца?"))setDraft(old=>old?.filter((_,j)=>i!==j)??null);}} onRow={(i,patch)=>setDraft(old=>old?.map((r,j)=>j===i?normalizeRosterRow({...r,...patch}):r)??null)} />;})}
 {!historical&&<>{summaryRows("Рекрутеры · экв. смен",data.map(x=>x.recruiters),"rec")}{summaryRows("Ёмкость КЦ, лидов",data.map(x=>x.kc),"kc")}{summaryRows("КЦ для ОМ",data.map(x=>x.om),"om")}{summaryRows("МП · экв. смен",data.map(x=>x.managers),"mp")}{summaryRows("Ёмкость МП, лидов",data.map(x=>x.mp),"mpl")}{summaryRows("КЦ + МП, лидов",data.map(x=>x.total),"total")}</>}
 </tbody></table></div>
 {archiveSource&&source.length>0&&<details className={styles.source}><summary>Исходные итоги таблицы (снимок, не меняется при редактировании)</summary><div className={styles.tableWrap}><table className={styles.table}><thead><tr><th>Показатель</th><th></th>{dates.map(i=><th key={i}>{i+1}</th>)}<th></th></tr></thead><tbody>{source.map((s,i)=>summaryRows(s.label,s.days,"src"+i))}</tbody></table></div></details>}
 </>:<div className={styles.contactGrid}>{shownContacts.map(({r,c})=><button type="button" className={styles.contactCard} key={r.key} onClick={()=>openPerson(r.key)}><strong>{r.name}</strong><span>{r.role} · {r.hours||"График не указан"}</span><span>{c?.telegram||"Telegram не указан"}</span><span>{c?.phone||"Телефон не указан"}</span><span>{c?.email||"Почта не указана"}</span><span>{c?.projects.length?c.projects.join(" · "):"Проекты не указаны"}</span></button>)}</div>}
 <p className={styles.footnote}>Контакты доступны только сотрудникам с правом просмотра раздела.</p>
 </>}
 </div>
 {person&&(selected||contact)&&<div className={styles.backdrop} onClick={()=>{setPerson(null);setContactDraft(null);}}><section className={styles.drawer} role="dialog" aria-modal="true" aria-label="Карточка сотрудника" onClick={e=>e.stopPropagation()}><div className={styles.header}><div><span className={styles.eyebrow}>КАРТОЧКА СОТРУДНИКА</span><h2>{contact?.full_name??selected?.name}</h2><p>{selected?.role} · {selected?.hours}</p></div><Button size="sm" onClick={()=>{setPerson(null);setContactDraft(null);}}>Закрыть</Button></div>
 {contactDraft?<div className={styles.contactForm}>{([["full_name","ФИО"],["phone","Рабочий телефон"],["email","Рабочая почта"],["telegram","Telegram"]] as const).map(([k,label])=><label key={k}>{label}<input value={contactDraft[k]} onChange={e=>setContactDraft({...contactDraft,[k]:e.target.value})}/></label>)}<label>Проекты и зоны ответственности (по одному на строку)<textarea rows={5} value={contactDraft.projects.join("\n")} onChange={e=>setContactDraft({...contactDraft,projects:e.target.value.split("\n")})}/></label><Button variant="primary" disabled={busy} onClick={saveContact}>Сохранить контакты</Button><Button onClick={()=>setContactDraft(null)}>Отмена</Button></div>:<><div className={styles.contactForm}><div><span>Телефон</span><strong>{contact?.phone||"Не указан"}</strong>{contact?.phone&&/^[+\d ()-]+$/.test(contact.phone)&&<a href={"tel:"+contact.phone.replace(/[ ()-]/g,"")}>Позвонить</a>}</div><div><span>Почта</span><strong>{contact?.email||"Не указана"}</strong>{contact?.email&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email)&&<a href={"mailto:"+contact.email}>Написать</a>}</div><div><span>Telegram</span><strong>{contact?.telegram||"Не указан"}</strong>{contact?.telegram&&/^@?[a-zA-Z0-9_]{5,32}$/.test(contact.telegram)&&<a href={"https://t.me/"+contact.telegram.replace(/^@/,"")} target="_blank" rel="noopener noreferrer">Открыть Telegram ↗</a>}</div><div><span>Текущее распределение проектов</span><div className={styles.projects}>{projects.length?projects.map((p,i)=><span key={i}>{p}</span>):"Не указано"}</div></div></div>{editAllowed&&<Button onClick={startContact}>Редактировать контакты и проекты</Button>}</>}
 {selected&&<><h3>Рабочие дни · {monthLabel(month)}</h3><div className={styles.personDays}>{dates.map(i=><span key={i} className={working(selected.days[i]??"",legacy)?styles.work:styles.off}>{i+1}<small>{selected.days[i]||"—"}</small></span>)}</div></>}
 </section></div>}
 </>;
}
function GroupRows({label,id,rows,allRows,count,legacy,draft,today,month,onPerson,onCell,onRemove,onRow}:{label:string;id:Group;rows:RosterRow[];allRows:RosterRow[];count:number;legacy:boolean;draft:boolean;today:number;month:string;onPerson:(key:string)=>void;onCell:(row:number,day:number,value:string)=>void;onRemove:(row:number)=>void;onRow:(row:number,patch:Partial<RosterRow>)=>void}){
 return <><tr className={styles.groupRow}><th colSpan={count+3}>{label} · {rows.length}</th></tr>{rows.map(r=>{const ix=allRows.indexOf(r);return <tr key={r.key+"-"+ix}><th className={styles.sticky} scope="row"><button className={styles.personButton} onClick={()=>onPerson(r.key)}>{r.name}<small>{r.role}</small></button>{draft&&<><input aria-label={"Должность "+r.name} value={r.role} onChange={e=>onRow(ix,{role:e.target.value})}/><select aria-label={"Подразделение "+r.name} value={r.group} disabled={isLeadershipRole(r.role)} onChange={e=>onRow(ix,{group:e.target.value as Group})}>{GROUPS.map(([g,l])=><option key={g} value={g}>{l}</option>)}</select><select aria-label={"Норма "+r.name} value={isLeadership(r)?"none":r.quota} disabled={isLeadership(r)} onChange={e=>onRow(ix,{quota:e.target.value as RosterRow["quota"]})}><option value="none">Без нормы</option><option value="recruiter">КЦ</option><option value="manager">МП</option></select><button className={styles.remove} onClick={()=>onRemove(ix)}>Убрать из месяца</button></>}</th><td>{draft?<input aria-label={"Часы "+r.name} value={r.hours} onChange={e=>onRow(ix,{hours:e.target.value})}/>:r.hours}</td>{Array.from({length:count},(_,i)=>{const v=r.days[i]??"";return <td key={i} title={r.name+" · "+(i+1)+" "+monthLabel(month)+" · "+(v||"нет отметки")} className={(working(v,legacy)?styles.work:v.trim()?styles.absence:styles.off)+" "+(today===i+1?styles.today:"")}>{draft?<select aria-label={r.name+" "+(i+1)+" число"} value={v} onChange={e=>onCell(ix,i,e.target.value)}>{[...new Set([...shiftCodes,v])].map(code=><option key={code} value={code}>{code||"—"}</option>)}</select>:v||"·"}</td>})}<td>{r.days.filter(v=>working(v,legacy)).length}</td></tr>})}{id==="recruitment"||id==="realization"?<tr className={styles.groupFoot}><th>На смене (в видимой группе)</th><td></td>{Array.from({length:count},(_,i)=><td key={i}>{rows.filter(r=>working(r.days[i]??"",legacy)).length}</td>)}<td></td></tr>:null}</>;
}
