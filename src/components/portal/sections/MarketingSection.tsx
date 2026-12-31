"use client";
import {Fragment,useEffect,useState} from "react";
import {createClient} from "@/lib/supabase/client";
import styles from "./MarketingSection.module.css";
type Row={row_number:number;row_kind:string;label?:string|null;values:Record<string,string|number|boolean>;formulas:Record<string,string>};
type Report={sheets:string[];sheet:string;headers:Row[];columns:number;rows:Row[];total:number;page:number;source:string;errors:number};
const number=new Intl.NumberFormat("ru-RU",{maximumFractionDigits:2});
function columnName(index:number){let label="";for(let n=index+1;n>0;n=Math.floor((n-1)/26))label=String.fromCharCode(65+(n-1)%26)+label;return label;}
export function MarketingSection(){
 const [sheet,setSheet]=useState("01.2026"),[query,setQuery]=useState(""),[page,setPage]=useState(0),[showEmpty,setShowEmpty]=useState(false);
 const [report,setReport]=useState<Report|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState(""),[retry,setRetry]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  const timer=setTimeout(async()=>{
   setBusy(true);setError("");
   try{
 const db=createClient();
 const from=()=>db.from("marketing_workbook_rows" as never);
 const headerCount=sheet==="data"?2:1;
 const {data:head,error:he}=await from().select("*").eq("sheet",sheet).lte("row_number",headerCount).order("row_number").abortSignal(controller.signal);
 if(he)throw he;
 let request=from().select("*",{count:"exact"}).eq("sheet",sheet).gt("row_number",headerCount);
 if(query.trim())request=request.ilike("label","%"+query.trim().replace(/[%_]/g,"") +"%");
 const {data:rows,error:re,count}=await request.order("row_number").range(0,9999).abortSignal(controller.signal);
 if(re)throw re;
 const headers=head as unknown as Row[], items=rows as unknown as Row[];
 const columns=Math.max(0,...headers.flatMap(r=>Object.keys(r.values).map(Number)),...items.flatMap(r=>Object.keys(r.values).map(Number)))+1;
 const body:Report={sheets:["01.2026","02.2026","03.2026","04.2026","05.2026","06.2026","07.2026","08.2026","09.2026","10.2026","data"],sheet,headers,columns,rows:items,total:count||0,page,source:"ВКР ПП отчет по лидам 2026 7.xlsx",errors:items.filter(r=>Object.values(r.values).some(v=>typeof v==="string"&&v.startsWith("#"))).length};
    setReport(body);
   }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:"Не удалось загрузить отчёт");}
   finally{if(!controller.signal.aborted)setBusy(false);}
  },200);
  return ()=>{clearTimeout(timer);controller.abort();};
 },[sheet,query,page,retry]);
 const [expandedColumns,setExpandedColumns]=useState<Record<string,boolean>>({});
 const allColumns=Array.from({length:report?.columns||0},(_,i)=>String(i));
 const summaryNames=["всего расходов на рекламу","всего: зарплата сотрудников","общая сумма расходов","всего обращений","всего лидов","средняя стоимость лида"];
 const normalize=(v:unknown)=>String(v??"").toLowerCase().replace(/\s+/g," ").trim();
 const totals=allColumns.filter(c=>summaryNames.includes(normalize(report?.headers[0]?.values[c])));
 const hasGroups=totals.length===6;
 const columns=hasGroups?allColumns.filter(c=>c==="0"||totals.includes(c)||totals.some((t,i)=>expandedColumns[sheet+":"+t]&&Number(c)>Number(totals[i-1]??0)&&Number(c)<Number(t))):allColumns;
 const visibleRows=(report?.rows||[]).filter(r=>showEmpty||Boolean(r.label?.trim()));
 const projectGroups=visibleRows.reduce<Record<string,Row[]>>((acc,row)=>{const label=row.label?.trim()||"Без проекта";const key=(["Бургер Кинг","Азбука Вкуса","Донат Кофе","Донатс Кофе","Мастер Деливери","Яндекс Лавка","Яндекс Еда","Яндекс РБ","Самокат Вахта"].find(p=>label.toLowerCase().startsWith(p.toLowerCase()))||label.split(/\s+/)[0])||"Без проекта";(acc[key]??=[]).push(row);return acc;},{});
 const [collapsedProjects,setCollapsedProjects]=useState<Record<string,boolean>>({});

 function projectValue(rows:Row[],column:string):number|null{
  const isTotal=(r:Row)=>/(?:итого|всего)\s*:?\s*$/i.test(r.label||"");
  const detail=rows.filter(r=>!isTotal(r));
  const source=detail.length?detail:rows.filter(isTotal);
  const sum=(key:string|undefined)=>{if(!key)return null;const nums=source.map(r=>r.values[key]).filter((v):v is number=>typeof v==="number"&&Number.isFinite(v));return nums.length?nums.reduce((a,b)=>a+b,0):null;};
  const name=normalize(report?.headers[0]?.values[column]);
  if(name==="средняя стоимость лида"){
   const expense=sum(totals[2]),leads=sum(totals[4]);
   return expense!==null&&leads!==null&&leads>0?expense/leads:null;
  }
  if(name.includes("стоимость лида"))return null;
  return sum(column);
 }

 return <section className={styles.wrap}>
  <header className={styles.heading}><div><h2>Отчёт по лидам · 2026</h2><p>Данные отчёта сохранены в базе портала</p></div><span className={styles.badge}>11 листов</span></header>
  <div className={styles.toolbar}>
   <label>Лист<select data-guide="marketing-sheet" aria-label="Лист отчёта" value={sheet} onChange={e=>{setSheet(e.target.value);setPage(0);setBusy(true);}}>
    {(report?.sheets||["01.2026","02.2026","03.2026","04.2026","05.2026","06.2026","07.2026","08.2026","09.2026","10.2026","data"]).map(s=><option key={s}>{s}</option>)}
   </select></label>
   <label className={styles.search}>Поиск по листу<input value={query} data-guide="marketing-search" aria-label="Поиск по листу" placeholder="Вакансия или город" onChange={e=>{setQuery(e.target.value);setPage(0);setBusy(true);}}/></label>
   <button onClick={()=>{setQuery("");setPage(0);}}>Сбросить</button>
   <button data-guide="marketing-empty" onClick={()=>setShowEmpty(v=>!v)}>{showEmpty?"Скрыть пустые строки":"Показать пустые строки"}</button>
  </div>
  {error?<div role="alert" className={styles.notice}>{error} <button onClick={()=>setRetry(r=>r+1)}>Повторить</button></div>:busy?<p role="status" className={styles.notice}>Загрузка таблицы…</p>:report&&<>
   <div className={styles.meta}><span>{report.source} · лист {report.sheet} · {report.total.toLocaleString("ru-RU")} строк</span>{report.errors>0&&<span>В исходном листе есть ошибки Excel — они сохранены как в файле.</span>}</div>
   <div className={styles.scroll} tabIndex={0} role="region" aria-label="Таблица маркетинга">
    <table><thead>{report.headers.map((r,idx)=><tr key={r.row_number}><th className={styles.corner}>{idx===0?"№":""}</th>{columns.map(c=><th key={c} className={c==="0"?styles.first:""}><small>{idx===0?columnName(Number(c)):""}</small>{idx===0&&hasGroups&&totals.includes(c)?<button aria-expanded={!!expandedColumns[sheet+":"+c]} onClick={()=>setExpandedColumns(p=>({...p,[sheet+":"+c]:!p[sheet+":"+c]}))} style={{textAlign:"left",color:"#174b87",fontWeight:650,background:"#e1edff",borderColor:"#bcd5f5"}}>{expandedColumns[sheet+":"+c]?"−":"+"} {String(r.values[c]??"")}</button>:String(r.values[c]??"")}</th>)}</tr>)}</thead>
    <tbody>{Object.entries(projectGroups).map(([project,rows])=><Fragment key={project}><tr className={styles.projectRow}><th className={styles.rowNumber}></th><th className={styles.first}><button className={styles.projectToggle} aria-expanded={collapsedProjects[project]===false} onClick={()=>setCollapsedProjects(p=>({...p,[project]:!(p[project]??true)}))}>{collapsedProjects[project]!==false?"▸":"▾"} {project} ({rows.length})</button></th>{columns.filter(c=>c!=="0").map(c=>{const value=projectValue(rows,c);return <td key={c} className={styles.numeric} style={{background:"#edf4ff",fontWeight:650}}>{value===null?"":number.format(value)}</td>})}</tr>{collapsedProjects[project]===false&&rows.map(r=><tr key={r.row_number} className={r.row_kind==="subtotal"?styles.subtotal:""}><th className={styles.rowNumber}>{r.row_number}</th>{columns.map(c=>{const raw=r.values[c];const v=typeof raw==="string"&&/^#(VALUE!|REF!|DIV\/0!|N\/A|NAME\?|NUM!|NULL!)/.test(raw)?"":raw;return <td key={c} className={[c==="0"?styles.first:"",typeof v==="number"?styles.numeric:"",typeof v==="string"&&v.startsWith("#")?styles.cellError:""].join(" ")} title={r.formulas[c]||String(v??"")}>{typeof v==="number"?number.format(v):String(v??"")}</td>})}</tr>)}</Fragment>)}</tbody></table>
    {!visibleRows.length&&<p className={styles.notice}>По запросу ничего не найдено.</p>}
   </div>
   <footer className={styles.footer}><button onClick={()=>setCollapsedProjects({})}>Свернуть все</button><button onClick={()=>setCollapsedProjects(Object.fromEntries(Object.keys(projectGroups).map(k=>[k,false])))}>Развернуть все</button><span>Нажмите на название проекта, чтобы увидеть строки по городам.</span></footer>
  </>}
 </section>;
}
