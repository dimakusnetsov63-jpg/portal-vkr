"use client";
import {useState} from "react";
export function employeeKey(value:string):string {
 return value.toLocaleLowerCase("ru").replace(/ё/g,"е").replace(/[()]/g," ").trim().split(/\s+/).filter(Boolean).sort().join(" ");
}
export function EmployeePicker({inputId,value,options,preferred,status,onChange,onAdd}:{inputId:string;value:string;options:string[];preferred:Set<string>;status:"loading"|"ready"|"error";onChange:(v:string)=>void;onAdd:(v:string)=>void}){
 const [open,setOpen]=useState(false);
 const [query,setQuery]=useState("");
 const tokens=employeeKey(query).split(" ").filter(Boolean);
 const matches=options.filter(n=>tokens.every(t=>employeeKey(n).split(" ").some(w=>w.startsWith(t))));
 const exact=options.some(n=>employeeKey(n)===employeeKey(value));
 const choose=(n:string)=>{onChange(n);setOpen(false);setQuery("");};
 return <div onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setOpen(false);}}>
 <input id={inputId} value={value} placeholder="Фамилия Имя" maxLength={200} autoComplete="off" onFocus={()=>{setOpen(true);setQuery("");}} onChange={e=>{onChange(e.target.value);setQuery(e.target.value);setOpen(true);}} onKeyDown={e=>{if(e.key==="Escape"&&open){e.stopPropagation();setOpen(false);}}}/>
 <button type="button" onClick={()=>{setOpen(v=>!v);setQuery("");}}>Выбрать из списка</button>
 {open&&<div style={{maxHeight:240,overflowY:"auto",display:"grid",gap:4}}>
 {status==="error"?<span role="alert">Не удалось загрузить сотрудников.</span>:status==="loading"?<span>Загрузка сотрудников…</span>:<>
 {[true,false].map(first=>{const names=matches.filter(n=>preferred.has(employeeKey(n))===first);return names.length>0&&<div key={String(first)} style={{display:"grid",gap:4}}><strong>{first?"Сотрудники проекта":"Остальные сотрудники отдела"}</strong>{names.map(n=><button type="button" key={n} onClick={()=>choose(n)}>{n}</button>)}</div>;})}
 {!matches.length&&<span>Нет совпадений</span>}
 {!exact&&value.trim().split(/\s+/).length>=2&&<button type="button" onClick={()=>{const name=value.trim().replace(/\s+/g," ");if(window.confirm("Добавить нового сотрудника: "+name+"? Проверьте, что его нет в списке.")){onAdd(name);setOpen(false);}}}>Добавить сотрудника: {value.trim()}</button>}
 </>}
 </div>}
 </div>;
}
