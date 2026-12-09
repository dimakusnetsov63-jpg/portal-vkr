"use client";
import {useEffect,useMemo,useState} from "react";
import {usePortal} from "@/components/portal/context/PortalContext";
import {Button} from "@/components/portal/ui/Button";
import {createClient} from "@/lib/supabase/client";
import {listKnowledgeCatalog,type CatalogMaterial} from "../knowledge/knowledgeCatalog";
import type {Material} from "../knowledge/knowledgeModel";
import {ScriptWorkspace} from "../knowledge/ScriptWorkspace";
import {joinRatesWithCards} from "../rates/rateMetrics";
import {linkedScripts,scriptRateCompatible,tariffInterviewValues,offerText} from "./vacancyScriptModel";
import styles from "./VacancyDetail.module.css";

export function VacancyScripts({projectTitle,rateId}:{projectTitle:string;rateId:string}){
 const {can,canEdit,currentUser,rates,rateCards,pushToast,goto}=usePortal();
 const allowed=can("knowledge"),ratesAllowed=can("rates");
 const [catalog,setCatalog]=useState<CatalogMaterial[]>([]);
 const [loading,setLoading]=useState(true),[error,setError]=useState("");
 const [reload,setReload]=useState(0),[chosen,setChosen]=useState("");
 const [body,setBody]=useState<{key:string;material:Material|null;error:string}|null>(null);
 useEffect(()=>{
  if(!allowed)return;
  let cancelled=false;
  async function load(){try{const data=await listKnowledgeCatalog();if(!cancelled){setCatalog(data);setError("");}}catch{if(!cancelled)setError("Не удалось загрузить список скриптов.");}finally{if(!cancelled)setLoading(false);}}
  void load();return()=>{cancelled=true;};
 },[allowed,reload]);
 const scripts=useMemo(()=>linkedScripts(catalog,projectTitle),[catalog,projectTitle]);
 const selected=scripts.find(s=>s.id===chosen)??(scripts.length===1?scripts[0]:undefined);
 const id=selected?.id,version=selected?.updated_at,key=id+":"+version;
 useEffect(()=>{
  if(!allowed||!id||!version)return;
  let cancelled=false;
  async function load(){try{const {data,error}=await createClient().from("knowledge_materials").select("*").eq("id",id!).eq("updated_at",version!).eq("category","scripts").eq("archived",false).single();if(error)throw error;if(!cancelled)setBody({key,material:data,error:""});}catch{if(!cancelled)setBody({key,material:null,error:"Не удалось загрузить текст. Обновите список скриптов."});}}
  void load();return()=>{cancelled=true;};
 },[allowed,id,version,key,reload]);
 const tariff=useMemo(()=>ratesAllowed&&rateId?joinRatesWithCards(rates.filter(r=>r.id===rateId),rateCards)[0]:undefined,[ratesAllowed,rateId,rates,rateCards]);
 const compatible=!!(selected&&tariff&&scriptRateCompatible(selected,tariff));
 const autoValues=compatible&&tariff?tariffInterviewValues(tariff):undefined;
 const material=body?.key===key?body.material:null;
 async function copy(text:string){try{await navigator.clipboard.writeText(text);pushToast("Текст скопирован");}catch{pushToast("Не удалось скопировать текст","error");}}
 function retry(){setLoading(true);setError("");setBody(null);setReload(n=>n+1);}
 if(!allowed)return <p className={styles.plainText}>Для просмотра скриптов требуется право доступа к базе знаний.</p>;
 if(loading)return <p className={styles.plainText}>Загрузка скриптов проекта…</p>;
 if(error)return <div className={styles.scriptNotice}>{error} <Button size="sm" onClick={retry}>Повторить</Button></div>;
 if(!scripts.length)return <div className={styles.scriptNotice}>Для проекта пока нет связанного действующего скрипта. Архивные сценарии не подставляются автоматически.{canEdit("knowledge")&&<Button size="sm" onClick={()=>goto("knowledge")}>Добавить или связать в базе знаний</Button>}</div>;
 return <div className={styles.scriptPane}>
  <div className={styles.scriptToolbar}><label>Скрипт проекта<select value={selected?.id??""} onChange={e=>setChosen(e.target.value)}><option value="">Выберите сценарий</option>{scripts.map(s=><option key={s.id} value={s.id}>{s.title}</option>)}</select></label>{canEdit("knowledge")&&<Button size="sm" onClick={()=>goto("knowledge")}>Управление скриптами</Button>}</div>
  {!selected?<p className={styles.plainText}>Выберите подходящий сценарий. Разные вакансии одного проекта могут иметь разные условия.</p>:<>
  {tariff&&!compatible?<div className={styles.scriptNotice}>Выбранная должность не соответствует этому скрипту. Автоподстановка отключена — выберите подходящий тариф или заполните условия вручную.</div>:!autoValues?<div className={styles.scriptNotice}>{ratesAllowed?"Выберите город и тариф выше для автоматического заполнения. Пока условия можно вводить вручную.":"Нет права просмотра ставок; автоматическое заполнение недоступно."}</div>:<p className={styles.scriptNotice}>Город, должность и расчётные условия связаны с выбранным тарифом. При смене тарифа обновляются сразу. Проверьте соответствие текста вакансии и условий.</p>}
  {body?.key===key&&body.error?<div className={styles.scriptNotice}>{body.error} <Button size="sm" onClick={retry}>Повторить</Button></div>:!material?<p className={styles.plainText}>Загрузка текста скрипта…</p>:<ScriptWorkspace key={key} material={material} recruiterName={currentUser.full_name} onCopy={copy} autoValues={autoValues} liveOffer={autoValues?offerText(autoValues):undefined}/>}
  </>}
 </div>;
}
