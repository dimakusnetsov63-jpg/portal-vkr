"use client";
import {useEffect,useMemo,useState} from "react";
import {createClient} from "@/lib/supabase/client";
import {Panel,PanelBody,PanelHead} from "@/components/portal/ui/Panel";
import styles from "./SettingsSection.module.css";

type Group={code:string;label:string};
type Address={id:string;project:string;city:string;full_address:string};
type Rule={project:string;city:string;address_id:string|null;group_code:string;visible:boolean};
type User={id:string;full_name:string;login:string};

const TEMPLATES:{label:string;groups:string[]}[]=[
 {label:"Всем",groups:["bragin","marketing","contractors"]},
 {label:"Только Брагин",groups:["bragin"]},
 {label:"Только Маркетинг",groups:["marketing"]},
 {label:"Только Подрядчики",groups:["contractors"]},
 {label:"Брагин + Маркетинг",groups:["bragin","marketing"]},
 {label:"Маркетинг + Подрядчики",groups:["marketing","contractors"]},
];

export function VisibilityMatrixPanel(){
 const [groups,setGroups]=useState<Group[]>([]);
 const [addresses,setAddresses]=useState<Address[]>([]);
 const [rules,setRules]=useState<Rule[]>([]);
 const [users,setUsers]=useState<User[]>([]);
 const [members,setMembers]=useState<Record<string,string[]>>({});
 const [query,setQuery]=useState(""); const [busy,setBusy]=useState(true); const [saving,setSaving]=useState<string|null>(null);
 const db=createClient() as any;
 useEffect(()=>{let live=true;(async()=>{const [g,a,r,u,m]=await Promise.all([
  db.from("visibility_groups").select("code,label").order("label"),
  db.from("addresses").select("id,project,city,full_address").is("archived_at",null).order("project").order("city").order("full_address").range(0,4999),
  db.from("visibility_rules").select("project,city,address_id,group_code,visible"),
  db.rpc("portal_admin_list_users"),
  db.from("visibility_group_members").select("group_code,user_id")
 ]);if(live){setGroups(g.data??[]);setAddresses(a.data??[]);setRules(r.data??[]);
   setUsers((u.data??[]) as User[]);
   const grouped:Record<string,string[]>={};for(const row of (m.data??[]) as {group_code:string;user_id:string}[])(grouped[row.group_code]??=[]).push(row.user_id);setMembers(grouped);setBusy(false);}})();return()=>{live=false;};},[]);
 const visible=useMemo(()=>{const q=query.trim().toLowerCase();return addresses.filter(a=>!q||[a.project,a.city,a.full_address].join(" ").toLowerCase().includes(q));},[addresses,query]);
 const selected=(a:Address)=>{const exact=rules.filter(r=>r.project===a.project&&r.city===a.city&&(r.address_id===a.id||r.address_id===null));const byGroup=new Map<string,boolean>();for(const g of groups){const hit=exact.find(r=>r.group_code===g.code&&r.address_id===a.id)||exact.find(r=>r.group_code===g.code&&r.address_id===null);if(hit)byGroup.set(g.code,hit.visible);}return byGroup;};
 const effective=(a:Address)=>{const scope=rules.filter(r=>r.project===a.project&&r.city===a.city&&(r.address_id===a.id||r.address_id===null));if(!scope.length)return new Set(groups.map(g=>g.code));const address=scope.filter(r=>r.address_id===a.id);const active=address.length?address:scope.filter(r=>r.address_id===null);return new Set(active.filter(r=>r.visible).map(r=>r.group_code));};
 const metrics=groups.map(g=>({label:g.label,visible:addresses.filter(a=>effective(a).has(g.code)).length}));
 const hidden=addresses.filter(a=>effective(a).size===0).length;
 const overlap=addresses.filter(a=>effective(a).size>1).length;
 const fullCities=[...new Set(addresses.map(a=>a.city))].filter(city=>addresses.filter(a=>a.city===city).every(a=>effective(a).size===groups.length));

 async function toggleMember(group_code:string,user_id:string,checked:boolean){
  const current=members[group_code]??[]; const next=checked?[...new Set([...current,user_id])]:current.filter(id=>id!==user_id);
  setMembers(old=>({...old,[group_code]:next}));
  if(checked) await db.from("visibility_group_members").upsert({group_code,user_id});
  else await db.from("visibility_group_members").delete().eq("group_code",group_code).eq("user_id",user_id);
 }
 async function save(a:Address,codes:string[]){setSaving(a.id);await db.from("visibility_rules").delete().eq("project",a.project).eq("city",a.city).eq("address_id",a.id);if(codes.length)await db.from("visibility_rules").insert(codes.map(group_code=>({project:a.project,city:a.city,address_id:a.id,group_code,visible:true})));setRules(old=>[...old.filter(r=>!(r.project===a.project&&r.city===a.city&&r.address_id===a.id)),...codes.map(group_code=>({project:a.project,city:a.city,address_id:a.id,group_code,visible:true}))]);setSaving(null);}
 if(busy)return <Panel><PanelHead><h3>Доступ к адресам</h3></PanelHead><PanelBody><p>Загрузка матрицы…</p></PanelBody></Panel>;
 return <Panel><PanelHead><h3>Доступ к адресам</h3><p>Проект → город → адрес. Чекбоксы определяют, кому показывать строку.</p></PanelHead><PanelBody>
  <div className={styles.settingsRow}><input placeholder="Поиск по проекту, городу или адресу" value={query} onChange={e=>setQuery(e.target.value)}/><span>{visible.length} адресов</span></div>
  <div className={styles.settingsRow}><strong>Доступы</strong>{metrics.map(m=><span key={m.label}>{m.label}: {m.visible}</span>)}<span>Скрыто от всех: {hidden}</span><span>Пересечения: {overlap}</span><span>Города полностью открыты: {fullCities.length}</span></div>
  <div style={{overflowX:"auto"}}><table><thead><tr><th>Проект</th><th>Город</th><th>Адрес</th>{groups.map(g=><th key={g.code}>{g.label}</th>)}<th>Шаблон</th></tr></thead><tbody>
  {visible.map(a=>{const current=selected(a);const codes=groups.filter(g=>current.get(g.code)).map(g=>g.code);return <tr key={a.id}><td>{a.project}</td><td>{a.city}</td><td>{a.full_address}</td>{groups.map(g=><td key={g.code}><input type="checkbox" checked={current.get(g.code)??false} onChange={e=>save(a,e.target.checked?[...new Set([...codes,g.code])]:codes.filter(x=>x!==g.code))}/></td>)}<td>{TEMPLATES.map(t=><button key={t.label} disabled={saving===a.id} onClick={()=>save(a,t.groups)} style={{margin:2}}>{t.label}</button>)}</td></tr>;})}
  </tbody></table></div>
 <details style={{marginTop:16}}><summary>Состав групп</summary><div style={{overflowX:"auto"}}><table><thead><tr><th>Сотрудник</th>{groups.map(g=><th key={g.code}>{g.label}</th>)}</tr></thead><tbody>{users.map(u=><tr key={u.id}><td>{u.full_name}<small>{u.login}</small></td>{groups.map(g=><td key={g.code}><input type="checkbox" checked={(members[g.code]??[]).includes(u.id)} onChange={e=>toggleMember(g.code,u.id,e.target.checked)}/></td>)}</tr>)}</tbody></table></div></details>
 </PanelBody></Panel>;
}
