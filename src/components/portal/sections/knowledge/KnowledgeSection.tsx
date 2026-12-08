"use client";
import { useEffect, useMemo, useState } from "react";
import { usePortal } from "@/components/portal/context/PortalContext";
import { PageHead } from "@/components/portal/ui/PageHead";
import { Icon } from "@/components/portal/ui/Icon";
import { Button } from "@/components/portal/ui/Button";
import { createClient } from "@/lib/supabase/client";
import { CATEGORIES, paragraphs, searchMaterials, type Material } from "./knowledgeModel";
import styles from "./KnowledgeSection.module.css";

type Draft = Pick<Material,"title"|"category"|"project"|"body"|"source_url"|"source_note"|"archived">;
const blank: Draft = {title:"",category:"scripts",project:"",body:"",source_url:"",source_note:"",archived:false};
export function KnowledgeSection() {
 const {canEdit,pushToast} = usePortal();
 const editAllowed=canEdit("knowledge");
 const [rows,setRows]=useState<Material[]>([]);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState("");
 const [q,setQ]=useState("");
 const [category,setCategory]=useState("");
 const [project,setProject]=useState("");
 const [archive,setArchive]=useState(false);
 const [selectedId,setSelectedId]=useState("");
 const [find,setFind]=useState("");
 const [draft,setDraft]=useState<Draft|null>(null);
 const [editingId,setEditingId]=useState<string|null>(null);
 const [saving,setSaving]=useState(false);
 const [reload,setReload]=useState(0);
 useEffect(()=>{
   let cancelled=false;
   async function load(){
     setLoading(true);setError("");
     try {
       const db=createClient();const result:Material[]=[];
       for(let offset=0;;offset+=100){
         const {data,error}=await db.from("knowledge_materials").select("*").order("title").order("id").range(offset,offset+99);
         if(error)throw error; result.push(...data);if(data.length<100)break;
       }
       if(!cancelled)setRows(result);
     }catch(e){if(!cancelled)setError(e instanceof Error?e.message:"Не удалось загрузить материалы");}
     finally{if(!cancelled)setLoading(false);}
   }
   void load();return()=>{cancelled=true;};
 },[reload]);
 const projects=useMemo(()=>[...new Set(rows.map(r=>r.project).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"ru")),[rows]);
 const filtered=useMemo(()=>searchMaterials(rows,q,category,project,archive),[rows,q,category,project,archive]);
 const selected=filtered.find(r=>r.id===selectedId)??filtered[0];
 const reset=()=>{setQ("");setCategory("");setProject("");setFind("");};
 function startEdit(row?:Material){setEditingId(row?.id??null);setDraft(row?{title:row.title,category:row.category,project:row.project,body:row.body,source_url:row.source_url,source_note:row.source_note,archived:row.archived}:{...blank,archived:archive});}
 function field<K extends keyof Draft>(key:K,value:Draft[K]){setDraft(d=>d?{...d,[key]:value}:null);}
 async function save(){
   if(!draft||!editAllowed||saving)return;
   if(!draft.title.trim()||(draft.source_url&&!/^https:\/\//i.test(draft.source_url))){pushToast("Укажите название и корректную HTTPS-ссылку","error");return;}
   setSaving(true);
   try{
     const db=createClient();
     const payload={...draft,title:draft.title.trim(),project:draft.project.trim()};
     const result=editingId?await db.from("knowledge_materials").update(payload).eq("id",editingId).select().single():await db.from("knowledge_materials").insert(payload).select().single();
     if(result.error)throw result.error;
     setRows(old=>[...old.filter(r=>r.id!==result.data.id),result.data].sort((a,b)=>a.title.localeCompare(b.title,"ru")));
     setArchive(result.data.archived);setSelectedId(result.data.id);reset();setDraft(null);pushToast("Материал сохранён");
   }catch{pushToast("Не удалось сохранить материал","error");}finally{setSaving(false);}
 }
 async function copy(body:string){try{await navigator.clipboard.writeText(body);pushToast("Текст скопирован");}catch{pushToast("Не удалось скопировать текст","error");}}
 const lines=selected?paragraphs(selected.body):[];
 const matching=find.trim()?lines.filter(t=>t.toLowerCase().includes(find.trim().toLowerCase())):lines;
 return <>
 <PageHead eyebrow="База знаний">Скрипты, ответы на возражения, документы и рабочие регламенты контакт-центра.</PageHead>
 <div className={styles.workspace}>
 <div className={styles.hero}>
 <div><span className={styles.eyebrow}>РАБОЧАЯ БИБЛИОТЕКА</span><h2>Вся информация для рекрутера</h2><p>Поиск по текстам, проектам и категориям. Архивные версии отделены от основного списка.</p></div>
 {editAllowed&&<Button onClick={()=>startEdit()} variant="primary"><Icon name="plus" size={16}/>Добавить материал</Button>}
 <label className={styles.search}><Icon name="search"/><input aria-label="Поиск в базе знаний" placeholder="Найти скрипт, правило, вопрос…" value={q} onChange={e=>{setQ(e.target.value);setFind("");}}/></label>
 </div>
 <div className={styles.categories}>
 {CATEGORIES.map(([id,label])=><button type="button" key={id} aria-pressed={category===id} className={category===id?styles.active:""} onClick={()=>{setCategory(category===id?"":id);setFind("");}}><Icon name={id==="scripts"||id==="objections"||id==="messages"?"message":id==="training"?"graduation":id==="rules"?"shield":"file"} size={19}/><strong>{label}</strong><small>{rows.filter(r=>r.archived===archive&&r.category===id).length} материалов</small></button>)}
 </div>
 <div className={styles.filters}>
 <div className={styles.toggle}><button type="button" aria-pressed={!archive} className={!archive?styles.active:""} onClick={()=>{setArchive(false);setFind("");}}>Основные</button><button type="button" aria-pressed={archive} className={archive?styles.active:""} onClick={()=>{setArchive(true);setFind("");}}>Архив</button></div>
 <select aria-label="Фильтр по проекту" value={project} onChange={e=>{setProject(e.target.value);setFind("");}}><option value="">Все проекты</option>{projects.map(p=><option key={p}>{p}</option>)}</select>
 <span>{filtered.length} материалов</span><Button variant="ghost" size="sm" onClick={reset}>Сбросить</Button>
 </div>
 {loading?<p>Загрузка базы знаний…</p>:error?<div className={styles.notice}>{error} <Button onClick={()=>setReload(n=>n+1)}>Повторить</Button></div>:<div className={styles.layout}>
 <aside className={styles.list} aria-label="Материалы">
 {filtered.length===0?<p className={styles.empty}>Ничего не найдено.</p>:filtered.map(r=><button type="button" key={r.id} className={selected?.id===r.id?styles.selected:""} aria-pressed={selected?.id===r.id} onClick={()=>{setSelectedId(r.id);setFind("");}}><span>{CATEGORIES.find(([id])=>id===r.category)?.[1]}{r.project?" · "+r.project:""}</span><strong>{r.title}</strong><small>{r.body?"Текст доступен":"Ссылка на источник"}</small></button>)}
 </aside>
 <article className={styles.reader}>
 {selected?<><div className={styles.readerHead}><div><span className={styles.eyebrow}>{CATEGORIES.find(([id])=>id===selected.category)?.[1]}{selected.project?" · "+selected.project:""}</span><h2>{selected.title}</h2></div><div className={styles.actions}>{selected.body&&<Button size="sm" variant="default" onClick={()=>copy(selected.body)}>Копировать текст</Button>}{editAllowed&&<Button size="sm" onClick={()=>startEdit(selected)}>Редактировать</Button>}</div></div>
 {selected.archived&&<p className={styles.notice}>Архивный материал. Не использовать как действующую инструкцию без проверки.</p>}
 {selected.source_note&&<p className={styles.meta}>{selected.source_note}</p>}
 <p className={styles.meta}>Информация из внутреннего источника. Проверяйте актуальность условий и нормативов.</p>
 {selected.source_url.startsWith("https://")&&<a className={styles.link} href={selected.source_url} target="_blank" rel="noopener noreferrer">Открыть оригинал ↗</a>}
 {selected.body?<><label className={styles.search}><Icon name="search" size={16}/><input aria-label="Поиск внутри материала" value={find} onChange={e=>setFind(e.target.value)} placeholder="Найти в этом материале…"/></label>
 <div className={styles.body}>{matching.length?matching.map((line,i)=><p key={i}>{line}</p>):<p>Совпадений не найдено.</p>}</div></>:<p className={styles.empty}>Полный текст не импортирован. Используйте ссылку на исходный материал.</p>}
 </>:<p className={styles.empty}>Выберите материал слева.</p>}
 </article>
 </div>}
 </div>
 {draft&&editAllowed&&<div className={styles.modalBackdrop}><section className={styles.editor} role="dialog" aria-modal="true" aria-label="Редактирование материала"><h2>{editingId?"Редактировать материал":"Новый материал"}</h2><label>Название<input value={draft.title} onChange={e=>field("title",e.target.value)}/></label><label>Категория<select value={draft.category} onChange={e=>field("category",e.target.value)}>{CATEGORIES.map(([id,l])=><option key={id} value={id}>{l}</option>)}</select></label><label>Проект<input value={draft.project} onChange={e=>field("project",e.target.value)}/></label><label>Источник<input value={draft.source_url} onChange={e=>field("source_url",e.target.value)}/></label><label>Примечание<input value={draft.source_note} onChange={e=>field("source_note",e.target.value)}/></label><label>Текст<textarea rows={12} value={draft.body} onChange={e=>field("body",e.target.value)}/></label><label className={styles.check}><input type="checkbox" checked={draft.archived} onChange={e=>field("archived",e.target.checked)}/>В архиве</label><div className={styles.actions}><Button disabled={saving} variant="default" onClick={()=>setDraft(null)}>Отмена</Button><Button variant="primary" disabled={saving} onClick={save}>{saving?"Сохранение…":"Сохранить"}</Button></div></section></div>}
 </>;
}
