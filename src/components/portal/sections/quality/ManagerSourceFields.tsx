"use client";
import {Badge} from "@/components/portal/ui/Badge";
import type {QualityChecklistTree} from "@/lib/supabase/quality.types";
import primitives from "@/components/portal/ui/primitives.module.css";
import styles from "./QualitySection.module.css";
import {sourceRule,sourceScore,type ManagerAnswers} from "./managerSourceModel";
export function ManagerSourceFields({tree,answers,onChange,disabled=false}:{tree:QualityChecklistTree;answers:ManagerAnswers;onChange?:(id:string,value:0|1|2|null,note:string)=>void;disabled?:boolean}){
 const score=sourceScore(tree,answers);
 return <div className={styles.checklist}>{tree.groups.map(({group,items},index)=>{
  const result=score.groups[index];
  return <section className={styles.checklistGroup} key={group.id}>
   <header className={styles.checklistGroupHead}><h4>{index+1}. {group.title}</h4><div className={styles.groupScore}>{onChange&&<span className={primitives.muted}>Осталось {result.unanswered}</span>}<Badge color="blue">{onChange?result.earned+" / ":""}{result.max} баллов</Badge></div></header>
   <div className={styles.checklistItems}>{items.map((item,i)=>{
    const rule=sourceRule(item.source_rule),answer=answers[item.id]??{value:null,note:""};
    const variants=([["Нет",0,0],["Частично",1,rule?.partialPoints??0],["Да",2,item.weight]] as const).filter(([label])=>rule?.allowed.includes(label)??label!=="Частично");
    return <div className={styles.managerItem} key={item.id}>
     <div className={styles.managerQuestion}><span className={styles.managerNumber}>{rule?.number??i+1}.</span><div><div className={styles.managerText}>{item.title}</div><span className={styles.fieldNote}>Максимум {item.weight} баллов · строка {rule&&rule.row>0?rule.row:"—"}</span></div></div>
     {rule&&<details className={styles.managerCriteria}><summary>Расшифровка критериев и баллы</summary><div className={styles.managerText}>{rule.criteria}</div><p className={styles.fieldNote}>{rule.pointsLabel}</p>{rule.allowed.includes("Частично")&&<p className={styles.fieldNote}>По формуле: «Частично» = {rule.partialPoints} балла.</p>}</details>}
     <div className={styles.managerControls}>{variants.map(([label,value,points])=><button type="button" key={value} disabled={disabled||!onChange} aria-pressed={answer.value===value} className={styles.managerAnswer} data-answer={value} onClick={()=>onChange?.(item.id,value,answer.note)}>{label}<small>{points} балл.</small></button>)}</div>
     {onChange&&<label className={primitives.field}><span>Комментарии / подробности оценки</span><textarea rows={2} value={answer.note} disabled={disabled} onChange={e=>onChange(item.id,answer.value,e.target.value)}/></label>}
    </div>;
   })}</div>
  </section>;
 })}</div>;
}
