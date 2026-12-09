"use client";
import {useState} from "react";
import {Button} from "./Button";
import {tablePage} from "./tablePage";
import primitives from "./primitives.module.css";

export function useTablePage(total:number,resetKey:string){
 const [state,setState]=useState({key:resetKey,page:1});
 const window=tablePage(total,state.key===resetKey?state.page:1);
 return {...window,go:(page:number)=>setState({key:resetKey,page:tablePage(total,page).page})};
}
export function TablePageControls({total,window}:{total:number;window:ReturnType<typeof useTablePage>}){
 return <footer className={primitives.pager} style={{flexWrap:"wrap",gap:8}}>
 <span>Показано {total?window.start+1:0}–{window.end} из {total}</span>
 <div style={{display:"flex",alignItems:"center",gap:6,flexWrap:"wrap"}}>
 <Button size="sm" disabled={window.page===1} onClick={()=>window.go(1)} aria-label="Первая страница">«</Button>
 <Button size="sm" disabled={window.page===1} onClick={()=>window.go(window.page-1)}>Назад</Button>
 <label style={{display:"flex",alignItems:"center",gap:4}}>Страница <select aria-label="Страница таблицы" className={primitives.select} value={window.page} onChange={e=>window.go(Number(e.target.value))}>{Array.from({length:window.count},(_,i)=><option key={i+1} value={i+1}>{i+1}</option>)}</select> из {window.count}</label>
 <Button size="sm" disabled={window.page===window.count} onClick={()=>window.go(window.page+1)}>Далее</Button>
 <Button size="sm" disabled={window.page===window.count} onClick={()=>window.go(window.count)} aria-label="Последняя страница">»</Button>
 </div>
 <span>Горизонтальная прокрутка таблицы ↑</span>
 </footer>;
}
