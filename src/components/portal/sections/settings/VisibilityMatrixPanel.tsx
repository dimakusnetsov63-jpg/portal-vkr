"use client";

import {useEffect,useMemo,useState} from "react";
import {createClient} from "@/lib/supabase/client";
import {Panel,PanelBody,PanelHead} from "@/components/portal/ui/Panel";

type Group={code:string;label:string};
type Address={id:string;project:string;city:string;full_address:string};
type Rule={project:string;city:string;address_id:string|null;group_code:string;visible:boolean};
type User={id:string;full_name:string;login:string};

const templates=[
 {label:"Всем",groups:["bragin","marketing","contractors"]},
 {label:"Только Брагин",groups:["bragin"]},
 {label:"Только Маркетинг",groups:["marketing"]},
 {label:"Только Подрядчики",groups:["contractors"]},
 {label:"Брагин + Маркетинг",groups:["bragin","marketing"]},
 {label:"Маркетинг + Подрядчики",groups:["marketing","contractors"]},
];

export function VisibilityMatrixPanel(){
 const db=createClient() as any;
 const [groups,setGroups]=useState<Group[]>([]);
 const [addresses,setAddresses]=useState<Address[]>([]);
 const [rules,setRules]=useState<Rule[]>([]);
 const [users,setUsers]=useState<User[]>([]);
 const [members,setMembers]=useState<Record<string,string[]>>({});
 const [openProjects,setOpenProjects]=useState<Record<string,boolean>>({});
 const [openCities,setOpenCities]=useState<Record<string,boolean>>({});
 const [query,setQuery]=useState("");
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState<string|null>(null);

 useEffect(()=>{let active=true;
  (async()=>{
   const [g,a,r,u,m]=await Promise.all([
    db.from("visibility_groups").select("code,label").order("label"),
    db.from("addresses").select("id,project,city,full_address").is("archived_at",null).order("project").order("city").order("full_address").range(0,4999),
    db.from("visibility_rules").select("project,city,address_id,group_code,visible"),
    db.rpc("portal_admin_list_users"),
    db.from("visibility_group_members").select("group_code,user_id"),
   ]);
   if(!active)return;
   setGroups(g.data??[]);setAddresses(a.data??[]);setRules(r.data??[]);setUsers((u.data??[]) as User[]);
   const map:Record<string,string[]>={};
   for(const row of (m.data??[]) as {group_code:string;user_id:string}[])(map[row.group_code]??=[]).push(row.user_id);
   setMembers(map);setLoading(false);
  })();
  return()=>{active=false;};
 },[]);

 const projects=useMemo(()=>Array.from(new Set(addresses.map(a=>a.project)).sort(),[addresses]);
 const citiesFor=(project:string)=>Array.from(new Set(addresses.filter(a=>a.project===project).map(a=>a.city))).sort();
 const addressesFor=(project:string,city:string)=>addresses.filter(a=>a.project===project&&a.city===city);
 const matches=(a:Address)=>!query.trim()||[a.project,a.city,a.full_address].join(" ").toLowerCase().includes(query.trim().toLowerCase());

 function codesFor(project:string,city:string,address_id:string|null){
  return new Set(rules.filter(r=>r.project===project&&r.city===city&&r.address_id===address_id&&r.visible).map(r=>r.group_code));
 }
 function effectiveCity(project:string,city:string){
  const cityRules=rules.filter(r=>r.project===project&&r.city===city&&r.address_id===null);
  return cityRules.length?new Set(cityRules.filter(r=>r.visible).map(r=>r.group_code)):new Set(groups.map(g=>g.code));
 }
 async function saveScope(project:string,city:string,address_id:string|null,codes:string[]){
  const key=address_id??project+"|"+city;
  setSaving(key);
  await db.from("visibility_rules").delete().eq("project",project).eq("city",city).is("address_id",address_id===null?null:undefined);
  if(address_id!==null)await db.from("visibility_rules").delete().eq("project",project).eq("city",city).eq("address_id",address_id);
  if(codes.length)await db.from("visibility_rules").insert(codes.map(group_code=>({project,city,address_id,group_code,visible:true})));
  setRules(old=>[...old.filter(r=>!(r.project===project&&r.city===city&&r.address_id===address_id)),...codes.map(group_code=>({project,city,address_id,group_code,visible:true}))]);
  setSaving(null);
 }
 async function toggle(group:string,project:string,city:string,address_id:string|null){
  const current=address_id===null?codesFor(project,city,null):codesFor(project,city,address_id);
  const next=new Set(current);next.has(group)?next.delete(group):next.add(group);
  await saveScope(project,city,address_id,Array.from(next));
 }
 async function setMembers(group_code:string,user_id:string,checked:boolean){
  if(checked)await db.from("visibility_group_members").upsert({group_code,user_id});
  else await db.from("visibility_group_members").delete().eq("group_code",group_code).eq("user_id",user_id);
  setMembers(old=>({...old,[group_code]:checked?[...new Set([...(old[group_code]??[]),user_id])]:(old[group_code]??[]).filter(id=>id!==user_id)}));
 }
 if(loading)return <Panel><PanelHead><h3>Матрица доступа</h3></PanelHead><PanelBody><p>Загрузка…</p></PanelBody></Panel>;
 return <Panel>
  <PanelHead><h3>Матрица доступа к потребности</h3><p>Сначала проект, затем город. Адресные исключения скрыты внутри города.</p></PanelHead>
  <PanelBody>
   <div style={{display:"flex",gap:12,alignItems:"center",marginBottom:12}}><input style={{flex:1}} placeholder="Поиск проекта, города или адреса" value={query} onChange={e=>setQuery(e.target.value)}/><span>{addresses.filter(matches).length} адресов</span></div>
   <div style={{overflowX:"auto"}}><table><thead><tr><th style={{textAlign:"left"}}>Проект / город</th>{groups.map(g=><th key={g.code}>{g.label}</th>)}<th>Адреса</th></tr></thead><tbody>
    {projects.map(project=>{const cities=citiesFor(project).filter(city=>addressesFor(project,city).some(matches));if(!cities.length)return null;return <tbody key={project}>
      <tr><th colSpan={groups.length+3} style={{textAlign:"left",background:"#f8fafc"}}><button onClick={()=>setOpenProjects(o=>({...o,[project]:!o[project]}))}>{openProjects[project]?"▾":"▸"} {project}</button></th></tr>
      {openProjects[project]&&cities.map(city=>{const cityCodes=effectiveCity(project,city);const cityAddresses=addressesFor(project,city).filter(matches);return <tr key={project+"|"+city}><th style={{textAlign:"left",paddingLeft:24}}><button onClick={()=>setOpenCities(o=>({...o,[project+"|"+city]:!o[project+"|"+city]}))}>{openCities[project+"|"+city]?"▾":"▸"} {city}</button></th>{groups.map(g=><td key={g.code}><input aria-label={city+" "+g.label} type="checkbox" checked={cityCodes.has(g.code)} onChange={()=>toggle(g.code,project,city,null)}/></td>)}<td>{cityAddresses.length}</td></tr>;})}
      {openProjects[project]&&cities.flatMap(city=>openCities[project+"|"+city]?[<tr key={project+"|"+city+"|addresses"}><td colSpan={groups.length+3} style={{padding:"4px 24px 12px"}}><div style={{fontSize:12,color:"#64748b",marginBottom:6}}>Адресные исключения · по умолчанию всем</div>{addressesFor(project,city).filter(matches).map(a=>{const explicit=codesFor(project,city,a.id);const active=rules.some(r=>r.project===project&&r.city===city&&r.address_id===a.id);const selected=active?explicit:new Set(groups.map(g=>g.code));return <div key={a.id} style={{display:"flex",gap:12,alignItems:"center",padding:"5px 0",borderTop:"1px solid #e2e8f0"}}><span style={{flex:1}}>{a.full_address}</span>{groups.map(g=><input key={g.code} aria-label={a.full_address+" "+g.label} type="checkbox" checked={selected.has(g.code)} onChange={()=>toggle(g.code,project,city,a.id)}/>)}<select value="" onChange={e=>{const t=templates.find(x=>x.label===e.target.value);if(t)saveScope(project,city,a.id,t.groups)}}><option value="">Шаблон</option>{templates.map(t=><option key={t.label}>{t.label}</option>)}</select></div>})}</td></tr>:[])}
    </tbody>})}
   </tbody></table></div>
   <details style={{marginTop:16}}><summary>Состав групп</summary><div style={{overflowX:"auto"}}><table><thead><tr><th>Сотрудник</th>{groups.map(g=><th key={g.code}>{g.label}</th>)}</tr></thead><tbody>{users.map(u=><tr key={u.id}><td>{u.full_name}<small>{u.login}</small></td>{groups.map(g=><td key={g.code}><input type="checkbox" checked={(members[g.code]??[]).includes(u.id)} onChange={e=>setMembers(g.code,u.id,e.target.checked)}/></td>)}</tr>)}</tbody></table></div></details>
  </PanelBody>
 </Panel>;
}
