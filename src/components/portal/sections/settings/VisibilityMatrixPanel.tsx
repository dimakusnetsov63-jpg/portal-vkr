"use client";
import {Fragment,memo,useState,useEffect,useMemo,type ReactNode} from "react";
import {useAddressReads} from "../../context/AddressReads";
import {createClient} from "@/lib/supabase/client";
import {readById} from "@/lib/supabase/readById";
type Address={id:string;project:string;city:string;full_address:string};
type Rule={project:string;city:string;address_id:string|null;group_code:string;visible:boolean};
const groups=[["marketing","Маркетинг"],["contractors","Подрядчики"],["bragin","Брагин"]];
const scopeKey = (project:string, city:string, id:string|null) => JSON.stringify([project,city,id]);
const allGroups = groups.map(g=>g[0]);

function CityAddresses({ project, city, render }: {
  project: string;
  city: string;
  render: (address: Address) => ReactNode;
}) {
  const [cards, setCards] = useState<Address[]>();
  const [failed, setFailed] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  useEffect(() => {
    const refresh = () => { if (!document.hidden) setRefreshTick(t => t + 1); };
    const timer = setInterval(refresh, 15000);
    window.addEventListener("focus", refresh);
    return () => { clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const db = createClient();
    readById(async (after, limit) => {
      let query = db.from("addresses").select("id,project,city,full_address")
        .eq("project", project).eq("city", city).is("archived_at", null);
      if (after) query = query.gt("id", after);
      const { data, error } = await query.order("id").limit(limit).abortSignal(controller.signal);
      if (error) throw error;
      return data;
    }, controller.signal).then(data => {
      if (!controller.signal.aborted) { setFailed(false); setCards(data.sort((a,b) => a.full_address.localeCompare(b.full_address))); }
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [project, city, refreshTick]);
  if (failed) return <div className="vmRow" role="alert">Не удалось загрузить адреса. Раскройте город повторно.</div>;
  if (!cards) return <div className="vmRow" role="status">Загрузка адресов…</div>;
  return cards.map(render);
}

export const VisibilityMatrixPanel = memo(function VisibilityMatrixPanel(){
 const db=useMemo(()=>createClient(),[]);
 const [scopes,setScopes]=useState<Pick<Address,"project"|"city">[]>([]);
 const reads=useAddressReads();
 const [updates,setUpdates]=useState<Map<string,{updated_at:string;estimated:boolean}>>(new Map());
 const [updatesFailed,setUpdatesFailed]=useState(false);
 useEffect(()=>{
   let stopped=false; let pending=false;
   async function refresh(){
     if(pending || document.hidden)return;
     pending=true;
     try {
       // RPC added by track_project_demand_updates; narrow response at this boundary.
       const {data,error}=await db.rpc("portal_demand_updates" as never);
       if(error)throw error;
       const rows=data as unknown as {project:string;updated_at:string;estimated:boolean}[];
       const currentScopes=await reads.cities(new AbortController().signal);
       if(!stopped){setUpdates(new Map(rows.map(r=>[r.project,r])));setScopes(currentScopes);setUpdatesFailed(false);}
     }catch{if(!stopped)setUpdatesFailed(true);}
     finally{pending=false;}
   }
   void refresh();
   const timer=setInterval(()=>void refresh(),15000);
   window.addEventListener("focus",refresh);
   document.addEventListener("visibilitychange",refresh);
   return ()=>{stopped=true;clearInterval(timer);window.removeEventListener("focus",refresh);document.removeEventListener("visibilitychange",refresh);};
 },[db,reads]);
 const [rules,setRules]=useState<Rule[]>([]);
 const [open,setOpen]=useState<Record<string,boolean>>({});
 const [busy,setBusy]=useState(true);
 const [error,setError]=useState("");
 const [q,search]=useState("");
 useEffect(()=>{
 const controller=new AbortController();
 Promise.all([
   reads.cities(controller.signal),
   readById(async (after,limit)=>{
     let query=db.from("visibility_rules").select("id,project,city,address_id,group_code,visible");
     if(after)query=query.gt("id",after);
     const {data,error}=await query.order("id").limit(limit).abortSignal(controller.signal);
     if(error)throw error;
     return data;
   },controller.signal),
 ]).then(([a,r])=>{
   if(controller.signal.aborted)return;
   setScopes(a);
   setRules(r);setBusy(false);
 }).catch(()=>{if(!controller.signal.aborted)setError("Не удалось загрузить права. Обновите страницу.")});
 return ()=>controller.abort();
 },[db,reads]);
 const byScope=useMemo(()=>{
   const index=new Map<string,string[]>();
   for(const rule of rules){
     const key=scopeKey(rule.project,rule.city,rule.address_id);
     const allowed=index.get(key)??[];
     if(rule.visible)allowed.push(rule.group_code);
     index.set(key,allowed);
   }
   return index;
 },[rules]);
 const tree=useMemo(()=>{
   const index=new Map<string,string[]>();
   for(const {project,city} of scopes){
     const cities=index.get(project)??[];
     cities.push(city);
     index.set(project,cities);
   }
   for(const cities of index.values())cities.sort();
   return index;
 },[scopes]);
 function codes(project:string,city:string,id:string|null):string[]{
 return byScope.get(scopeKey(project,city,id))??byScope.get(scopeKey(project,city,null))??allGroups;
 }
 async function save(project:string,cities:string[],id:string|null,code:string,on:boolean){
 setBusy(true);setError("");
 const rows=cities.map(city=>{
 const next=new Set(codes(project,city,id));
 if(on)next.add(code);else next.delete(code);
 return {city,address_id:id,codes:[...next]};
 });
 try{
 const result=await db.rpc("save_matrix_scopes",{p_project:project,p_rows:rows});
 if(result.error)throw result.error;
 setRules(old=>[...old.filter(r=>r.project!==project||!cities.includes(r.city)||r.address_id!==id),
 ...rows.flatMap(row=>groups.map(([group_code])=>({project,city:row.city,address_id:id,group_code,visible:row.codes.includes(group_code)})))]);
 }catch{setError("Изменения не сохранены. Попробуйте ещё раз.")}finally{setBusy(false)}
 }
 function row(project:string,cities:string[],city?:string,a?:Address){
 const key=JSON.stringify([project,city,a?.id]);
 const label=a?.full_address||city||project;
 const expanded=open[key]??(!city&&!!q.trim());
 return <div className="vmRow" key={key}>
 {a?<span style={{paddingLeft:52,color:"#526279"}}>{label}</span>:
 <button type="button" aria-expanded={expanded} style={{paddingLeft:city?30:4,fontWeight:city?450:650}} onClick={()=>setOpen(o=>({...o,[key]:!expanded}))}>
 <svg width="16" height="16" viewBox="0 0 16 16" style={{transform:expanded?"rotate(90deg)":"none",transition:"transform .15s"}}><path d="M6 4l4 4-4 4" stroke="#718096" strokeWidth="1.6" fill="none"/></svg>{label}
 {!city && <span title={updates.get(project)?.estimated ? "Историческая дата восстановлена по сохранённым данным; точные изменения отслеживаются с момента включения учёта" : "Последнее изменение потребности или состава адресов"} style={{marginLeft:8,fontSize:11,fontWeight:400,color:'#718096'}}>{updatesFailed ? 'Не удалось обновить' : updates.get(project) ? (updates.get(project)?.estimated ? '≈ ' : '') + new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Moscow'}).format(new Date(updates.get(project)!.updated_at)) + ' МСК' : '—'}</span>}
 </button>}
 {groups.map(([code,name])=>{
 const count=cities.filter(c=>codes(project,c,a?.id??null).includes(code)).length;
 return <label key={code}><input type="checkbox" aria-label={label+" · "+name} disabled={busy} checked={count===cities.length}
 ref={el=>{if(el)el.indeterminate=count>0&&count<cities.length}}
 onChange={e=>save(project,cities,a?.id??null,code,e.target.checked)}/></label>
 })}
 </div>
 }
 const projects=[...tree.keys()].sort();
 return <details className="vmPanel" open>
 <style>{`
 .vmPanel{background:white;border:1px solid #e5e9ef;border-radius:18px;margin-bottom:16px;overflow:hidden;font-size:14px;color:#19283d}
 .vmPanel summary,.vmRow button,.vmRow label{display:flex;align-items:center;gap:10px;cursor:pointer}
 .vmPanel summary{padding:15px 20px;font-weight:650;list-style:none}
 .vmPanel summary:after{content:"";width:7px;height:7px;border-right:2px solid #8090a5;border-bottom:2px solid #8090a5;margin-left:auto;transform:rotate(45deg)}
 .vmPanel[open] summary:after{transform:rotate(225deg)}
 .vmRow{display:grid;grid-template-columns:46% repeat(3,18%);align-items:center;min-height:48px;padding:0 16px;border-top:1px solid #edf0f5}
 .vmRow:hover{background:#f7fbff}
 .vmRow label{justify-content:center;height:44px}
 .vmRow input[type=checkbox]{width:19px;height:19px;accent-color:#0877e5;cursor:pointer}
 .vmRow b{text-align:center;font-weight:550}
 .vmRow button{text-align:left;min-height:44px}
 .vmRow input[type=search]{background:white;padding:7px 12px;border:1px solid #dee5ee;border-radius:9px;width:95%;max-width:320px}
 `}</style>
 <summary><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0877e5" strokeWidth="1.8"><rect x="4" y="10" width="16" height="11" rx="3"/><path d="M7 10V7a5 5 0 0110 0v3M12 14v3"/></svg>Матрица прав</summary>
 {error&&<p role="alert" style={{color:"#c33",padding:12}}>{error}</p>}
 <div style={{overflow:"auto",maxHeight:390}}><div style={{minWidth:660}}>
 <div className="vmRow" style={{position:"sticky",top:0,background:"#f6f8fb",color:"#46576d",fontSize:13,zIndex:1}}>
 <input type="search" placeholder="Проект или город" value={q} onChange={e=>{search(e.target.value);setOpen({})}}/>
 {groups.map(([code,name])=><b key={code}>{name}</b>)}</div>
 {busy&&!scopes.length&&!error&&<p style={{padding:16}}>Загрузка…</p>}
 {projects.map(p=>{
 const cities=tree.get(p)!;
 const shown=cities.filter(c=>(p+" "+c).toLowerCase().includes(q.trim().toLowerCase()));
 if(!shown.length)return null;
 return <Fragment key={p}>{row(p,cities)}
 {(open[JSON.stringify([p,null,null])]??!!q.trim())&&shown.map(c=><Fragment key={c}>
 {row(p,[c],c)}
 {open[JSON.stringify([p,c,null])]&&<CityAddresses project={p} city={c} render={a=>row(p,[c],c,a)}/>}
 </Fragment>)}</Fragment>
 })}
 </div></div></details>
});
