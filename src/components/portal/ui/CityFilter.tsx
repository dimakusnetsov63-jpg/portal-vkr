"use client";

import {useId,useMemo,useRef,useState} from "react";
import {Icon} from "./Icon";
import {searchCityOptions} from "./cityOptions";
import styles from "./CityFilter.module.css";

const LIMIT=50;
export function CityFilter({value,onChange,options}:{value:string;onChange:(value:string)=>void;options:string[]}){
  const [open,setOpen]=useState(false);
  const [query,setQuery]=useState("");
  const [active,setActive]=useState(0);
  const inputRef=useRef<HTMLInputElement>(null);
  const id=useId();
  const matches=useMemo(()=>searchCityOptions(options,query),[options,query]);
  const shown=matches.slice(0,LIMIT);
  const index=Math.min(active,Math.max(0,shown.length-1));
  function choose(city:string){onChange(city);setOpen(false);setQuery("");setActive(0);}
  function show(text:string){setQuery(text);setActive(0);setOpen(true);}
  function close(){setOpen(false);setActive(0);}
  return <div className={styles.wrap} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))close();}}>
    <input ref={inputRef} role="combobox" aria-label="Фильтр по городу" aria-expanded={open} aria-autocomplete="list" aria-controls={open?id:undefined} aria-activedescendant={open&&shown.length?id+"-"+index:undefined} autoComplete="off" placeholder="Все города — поиск" value={open?query:value}
      onFocus={()=>show("")}
      onClick={()=>{if(!open)show("");}}
      onChange={e=>{show(e.target.value);if(!e.target.value)onChange("");}}
      onKeyDown={e=>{
        if(e.key==="Escape"&&open){e.preventDefault();e.stopPropagation();close();}
        else if(e.key==="ArrowDown"||e.key==="ArrowUp"){
          e.preventDefault();
          if(!open){show("");return;}
          const next=Math.max(0,Math.min(shown.length-1,index+(e.key==="ArrowDown"?1:-1)));
          setActive(next);document.getElementById(id+"-"+next)?.scrollIntoView({block:"nearest"});
        }else if(e.key==="Enter"&&open){
          e.preventDefault();
          if(shown[index])choose(shown[index]);
        }
      }}/>
    <div className={styles.actions}>
      {(value||query)&&<button type="button" aria-label="Сбросить город" title="Все города" onMouseDown={e=>e.preventDefault()} onClick={()=>{choose("");}}><Icon name="x" size={14}/></button>}
      <button type="button" aria-label={open?"Закрыть список городов":"Открыть список городов"} onMouseDown={e=>e.preventDefault()} onClick={()=>{if(open)close();else{inputRef.current?.focus();show("");}}}><span className={open?styles.up:styles.down}><Icon name="chevron" size={14}/></span></button>
    </div>
    {open&&<div className={styles.panel}>
      <div className={styles.header}>Найдено: {matches.length} из {options.length}</div>
      <button type="button" className={styles.all} onMouseDown={e=>e.preventDefault()} onClick={()=>choose("")}>Все города</button>
      <div role="listbox" id={id} aria-label="Города из данных раздела">
        {shown.map((city,i)=><div id={id+"-"+i} key={city} role="option" aria-selected={city===value} className={i===index?styles.active:styles.option} onMouseDown={e=>e.preventDefault()} onMouseEnter={()=>setActive(i)} onClick={()=>choose(city)}>{city}</div>)}
      </div>
      {!shown.length&&<div className={styles.hint}>{options.length?"Нет совпадений. Попробуйте другое название.":"В текущей выборке нет городов."}</div>}
      {matches.length>LIMIT&&<div className={styles.hint}>Первые {LIMIT} вариантов. Введите название для уточнения.</div>}
    </div>}
  </div>;
}
