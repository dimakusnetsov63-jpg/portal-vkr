"use client";
import {useEffect,useId,useMemo,useState} from "react";
import {usePortal} from "@/components/portal/context/PortalContext";
import {Badge} from "@/components/portal/ui/Badge";
import {Button} from "@/components/portal/ui/Button";
import {EmployeePicker,employeeKey} from "./EmployeePicker";
import {Modal} from "@/components/portal/ui/Modal";
import {activeListOptions} from "@/lib/portal/candidateOptions";
import {getChecklistTree,saveReview,listQualityEmployeeHistory,type QualityEmployeeHistoryRow} from "@/lib/supabase/qualityRepo";
import type {QualityChecklistRow,QualityChecklistTree,QualityReviewWithScores,QualityDepartment} from "@/lib/supabase/quality.types";
import primitives from "@/components/portal/ui/primitives.module.css";
import styles from "./QualitySection.module.css";
import {ManagerSourceFields} from "./ManagerSourceFields";
import {emptyDetails,evidenceLinks,managerDetails,sourceMetricPreview,sourceScore,sourceSpec,sourceTemplates,type ManagerAnswers,type ManagerDetails} from "./managerSourceModel";
import {todayIso} from "./qualityFilters";

export function ManagerReviewForm({department,checklists,existing,onClose,onSaved}:{department:QualityDepartment;checklists:QualityChecklistRow[];existing:QualityReviewWithScores|null;onClose:()=>void;onSaved:()=>void}){
 const {listOptions,currentUser,pushToast}=usePortal();
 const review=existing?.review;
 const coordinator=department==="coordinator";
 const [city,setCity]=useState(review?.city??"");
 const [project,setProject]=useState(review?.project??"");
 const [chosen,setChosen]=useState(review?.checklist_id??"");
 const [number,setNumber]=useState(review?.review_number??"");
 const [date,setDate]=useState(review?.review_date??todayIso());
 const [reviewer,setReviewer]=useState(review?.reviewer_name??(currentUser.full_name||currentUser.login));
 const [employee,setEmployee]=useState(review?.employee_name??"");
 const [details,setDetails]=useState<ManagerDetails>(()=>review?managerDetails(review.manager_details):{...emptyDetails});
 const [recommendations,setRecommendations]=useState(review?.recommendations??"");
 const [isCase,setIsCase]=useState(review?.is_case??false);
 const [caseComment,setCaseComment]=useState(review?.case_comment??"");
 const [answers,setAnswers]=useState<ManagerAnswers>(()=>Object.fromEntries((existing?.scores??[]).map(s=>[s.item_id,{value:s.value===0||s.value===1||s.value===2?s.value:null,note:s.note??""}])));
 const [treeState,setTreeState]=useState<{id:string;tree:QualityChecklistTree|null;error:string}|null>(null);
 const [retry,setRetry]=useState(0),[saving,setSaving]=useState(false),[dirty,setDirty]=useState(false),[error,setError]=useState("");
 const templates=useMemo(()=>sourceTemplates(checklists,undefined,department),[checklists,department]);
 const options=useMemo(()=>[...new Set([...activeListOptions(listOptions,"project").map(o=>o.value),...templates.map(t=>t.project??"").filter(Boolean)])].sort((a,b)=>a.localeCompare(b,"ru")),[templates,listOptions]);
 const projectTemplates=templates.filter(t=>t.project===project);
 const selectedId=review?.checklist_id??(projectTemplates.find(t=>t.id===chosen)?.id??(projectTemplates.length===1?projectTemplates[0].id:""));
 const tree=treeState?.id===selectedId?treeState.tree:null;
 const treeError=treeState?.id===selectedId?treeState.error:"";
 const spec=tree?sourceSpec(tree.checklist.source_spec):null;
 const outdated=!!(review&&tree&&review.checklist_version!==tree.checklist.version);
 const score=sourceScore(tree,answers);
 const [history,setHistory]=useState<QualityEmployeeHistoryRow[]>([]);
 const [namesState,setNamesState]=useState<"loading"|"ready"|"error">("loading");
 const namesReady = namesState === "ready";
 const namesError = namesState === "error";
 const [namesRetry,setNamesRetry]=useState(0);
 const [newName,setNewName]=useState("");
 const employeeInputId = useId();
 useEffect(() => {
  const request = new AbortController();
  void listQualityEmployeeHistory(department, request.signal).then(rows => {
   if (request.signal.aborted) return;
   setHistory(rows);
   setNamesState("ready");
  }).catch(() => {
   if (!request.signal.aborted) setNamesState("error");
  });
  return () => request.abort();
 }, [department, namesRetry]);
 const employeeOptions=useMemo(()=>{const map=new Map<string,string>();for(const name of [...history.map(r=>r.employee_name),...activeListOptions(listOptions,coordinator?"coordinator":"manager").map(o=>o.value)]){const key=employeeKey(name);if(key&&!map.has(key))map.set(key,name);}return [...map.values()].sort((a,b)=>a.localeCompare(b,"ru"));},[history,listOptions,coordinator]);
 const projectNames=useMemo(()=>new Set(history.filter(r=>r.project===project).map(r=>employeeKey(r.employee_name))),[history,project]);
 useEffect(()=>{if(!selectedId)return;let cancelled=false;async function load(){try{const loaded=await getChecklistTree(selectedId);if(!cancelled)setTreeState({id:selectedId,tree:loaded,error:""});}catch{if(!cancelled)setTreeState({id:selectedId,tree:null,error:"Не удалось загрузить шаблон"});}}void load();return()=>{cancelled=true;};},[selectedId,retry]);
 function close(){if(saving)return;if(!dirty||window.confirm("Закрыть проверку? Несохранённые изменения пропадут."))onClose();}
 function selectProject(value:string){if(Object.keys(answers).length&&!window.confirm("При смене проекта ответы сбросятся. Продолжить?"))return;setProject(value);setChosen("");setAnswers({});setDirty(true);}
 function selectTemplate(value:string){if(Object.keys(answers).length&&!window.confirm("При смене шаблона ответы сбросятся. Продолжить?"))return;setChosen(value);setAnswers({});setDirty(true);}
 function changeDetail(k:keyof typeof emptyDetails,value:string){setDetails(old=>({...old,[k]:value}));setDirty(true);}
 async function submit(status:"draft"|"completed"){
  if(saving)return;
  if(outdated){setError("Шаблон изменился после сохранения проверки. Прежняя оценка защищена от пересчёта.");return;}
  if(!tree||!spec||tree.checklist.archived_at){setError("Выберите действующий шаблон проекта.");return;}
  if(!number.trim()||!date||!reviewer.trim()||!employee.trim()){setError("Заполните номер, дату, проверяющего и проверяемого сотрудника.");return;}
  if(!namesReady){setError(namesError?"Повторите загрузку списка сотрудников.":"Дождитесь загрузки списка сотрудников.");return;}
  const canonical=employeeOptions.find(n=>employeeKey(n)===employeeKey(employee));
  if(!canonical&&newName!==employee.trim()){setError("Выберите сотрудника из списка или подтвердите добавление нового.");return;}
  if(status==="completed"&&(score.unanswered||!evidenceLinks(details.evidence).length)){setError("Ответьте на все пункты и укажите ссылку на звонок или переписку.");return;}
  if(score.maximum!==100){setError("Некорректный максимум баллов шаблона. Обратитесь к администратору.");return;}
  setSaving(true);setError("");
  try{
   const saved=await saveReview({reviewId:review?.id??null,expectedVersion:review?.version??null,checklistId:tree.checklist.id,checklistVersion:tree.checklist.version,kind:"call",crmLeadId:null,reviewNumber:number.trim(),project,city:coordinator?city:null,employeeName:canonical??employee.trim(),reviewerName:reviewer,reviewDate:date,managerDetails:{evidence:details.evidence,strengths:details.strengths,weaknesses:details.weaknesses,conclusion:details.conclusion},recommendations,isCase,caseComment,status,answers:tree.groups.flatMap(g=>g.items.map(i=>({itemId:i.id,value:answers[i.id]?.value??null,isNa:false,note:answers[i.id]?.note??null})))});
   pushToast(status==="draft"?"Черновик сохранён":"Проверка сохранена · "+saved.total_score+" / 100 баллов");
   onSaved();onClose();
  }catch(e){setError(e instanceof Error?e.message:"Не удалось сохранить проверку");}finally{setSaving(false);}
 }
 return <Modal open wide onClose={close} title={coordinator?(review?"Тайная проверка координатора":"Новая тайная проверка координатора"):(review?"Тайная проверка менеджера":"Новая тайная проверка МПП")} footer={<><div className={styles.formTotal}>Итог: <Badge color={score.total>=90?"green":score.total>=70?"amber":"red"}>{outdated?(review?.total_score??"—"):tree?score.total+" / "+score.maximum:"—"}</Badge>{tree&&!outdated&&<span className={primitives.muted}>Осталось {score.unanswered}</span>}</div><div className={primitives.spacer}/><Button onClick={close} disabled={saving}>Отмена</Button><Button disabled={saving||!tree||outdated} onClick={()=>void submit("draft")}>Сохранить черновик</Button><Button variant="primary" disabled={saving||!tree||outdated||score.unanswered>0} onClick={()=>void submit("completed")}>{saving?"Сохранение…":"Сохранить"}</Button></>}>
  {error&&<div className={primitives.banner}>{error}</div>}
  {outdated&&<div className={primitives.banner}>Шаблон изменился после сохранения этой проверки. Результат и исходные ответы доступны в карточке; пересчёт по новой методике запрещён.</div>}
  <div className={styles.managerGrid}>
   <label className={primitives.field}><span>№ проверки</span><input value={number} maxLength={100} onChange={e=>{setNumber(e.target.value);setDirty(true);}}/></label>
   <label className={primitives.field}><span>Дата начала проверки</span><input type="date" value={date} onChange={e=>{setDate(e.target.value);setDirty(true);}}/></label>
   <label className={primitives.field}><span>Проект</span><select value={project} disabled={!!review} onChange={e=>selectProject(e.target.value)}><option value="">Выберите проект</option>{options.map(p=><option key={p}>{p}</option>)}</select></label>
   <label className={primitives.field}><span>Шаблон / направление</span><select value={selectedId} disabled={!!review||!project} onChange={e=>selectTemplate(e.target.value)}><option value="">Выберите шаблон</option>{projectTemplates.map(t=><option key={t.id} value={t.id}>{t.title}</option>)}{review&&!projectTemplates.some(t=>t.id===selectedId)&&<option value={selectedId}>{details.template_title??"Сохранённый шаблон"}</option>}</select></label>
   {coordinator&&<label className={primitives.field}><span>Город</span><input value={city} onChange={e=>{setCity(e.target.value);setDirty(true);}}/></label>}
   <label className={primitives.field}><span>Проверяющий</span><input value={reviewer} maxLength={200} onChange={e=>{setReviewer(e.target.value);setDirty(true);}}/></label>
   <div className={primitives.field}>
    <label htmlFor={employeeInputId}>{coordinator?"Проверяемый координатор":"Проверяемый менеджер"}</label>
    {namesError&&<Button size="sm" onClick={()=>{setNamesState("loading");setNamesRetry(n=>n+1);}}>
      Повторить загрузку сотрудников
    </Button>}
    <EmployeePicker inputId={employeeInputId} value={employee} options={employeeOptions} preferred={projectNames}
      status={namesState} onChange={v=>{setEmployee(v);setNewName("");setDirty(true);}}
      onAdd={v=>{setEmployee(v);setNewName(v);setDirty(true);}}/>
   </div>
  </div>
  {project&&!projectTemplates.length&&!review&&<div className={primitives.banner}>Для этого проекта нет шаблона в предоставленном исходнике. Чужой чек-лист не подставляется.</div>}
  {selectedId&&!tree&&<div className={primitives.banner}>{treeError||"Загрузка шаблона…"} {treeError&&<Button size="sm" onClick={()=>{setTreeState(null);setRetry(n=>n+1);}}>Повторить</Button>}</div>}
  {tree&&spec&&!outdated&&<>
   <div className={styles.managerSourceHeader}><div><strong>{tree.checklist.title}</strong><p className={styles.fieldNote}>Максимум 100 баллов · веса и шкалы действующего шаблона</p>{spec.hiddenTest&&<p className={styles.fieldNote}>Скрытая тестовая вкладка исходника. Используйте с учётом этого статуса.</p>}</div>{spec.sourceUrl&&<a href={spec.sourceUrl} target="_blank" rel="noreferrer">Исходник ↗</a>}</div>
   {spec.legend.length>0&&<details className={styles.managerCriteria}><summary>Легенда и инструкция проверяющего (текст исходника)</summary>{spec.legend.map((line,i)=><p key={i} className={styles.managerText}>{line}</p>)}</details>}
   <ManagerSourceFields tree={tree} answers={answers} disabled={saving} onChange={(id,value,note)=>{setAnswers(old=>({...old,[id]:{value,note}}));setDirty(true);}}/>
   <details className={styles.managerCriteria}><summary>{coordinator?"Исходные показатели (для сопоставления с таблицей)":"Расчётные показатели из исходника"}</summary><dl className={primitives.kvList}>{sourceMetricPreview(tree,answers).map((m,i)=><div className={primitives.kvRow} key={i}><dt>{m.label}</dt><dd>{m.value??"—"}{m.kind==="block"?"%":""}</dd></div>)}</dl></details>
  </>}
  <div className={styles.managerSourceHeader}><strong>{coordinator?"Общие выводы о работе координатора":"Общие выводы о работе менеджера"}</strong></div>
  <div className={styles.managerGrid}>{([["strengths","Сильные стороны"],["weaknesses","Слабые стороны"],["conclusion","Выводы"]] as const).map(([k,label])=><label className={primitives.field} key={k}><span>{label}</span><textarea rows={3} value={details[k]} onChange={e=>changeDetail(k,e.target.value)}/></label>)}<label className={primitives.field}><span>Рекомендации</span><textarea rows={3} maxLength={4000} value={recommendations} onChange={e=>{setRecommendations(e.target.value);setDirty(true);}}/></label></div>
  <label className={primitives.field}><span>Доказательная база — ссылка на звонок / переписку (обязательно)</span><textarea rows={3} value={details.evidence} onChange={e=>changeDetail("evidence",e.target.value)} placeholder="https://…"/></label>
  <label className={primitives.checkLabel}><input type="checkbox" checked={isCase} onChange={e=>{setIsCase(e.target.checked);setDirty(true);}}/>Кейс в аудиотеку</label>
  {isCase&&<label className={primitives.field}><span>Почему это кейс</span><textarea rows={2} maxLength={4000} value={caseComment} onChange={e=>{setCaseComment(e.target.value);setDirty(true);}}/></label>}
 </Modal>;
}
