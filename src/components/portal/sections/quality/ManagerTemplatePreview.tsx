"use client";
import {useEffect,useState} from "react";
import {Button} from "@/components/portal/ui/Button";
import {getChecklistTree} from "@/lib/supabase/qualityRepo";
import type {QualityChecklistTree} from "@/lib/supabase/quality.types";
import {ManagerSourceFields} from "./ManagerSourceFields";
import {sourceSpec} from "./managerSourceModel";
import styles from "./QualitySection.module.css";
export function ManagerTemplatePreview({id,onClose}:{id:string;onClose:()=>void}){
 const [tree,setTree]=useState<QualityChecklistTree|null>(null),[error,setError]=useState("");
 useEffect(()=>{let cancelled=false;getChecklistTree(id).then(t=>{if(!cancelled)setTree(t);}).catch(()=>{if(!cancelled)setError("Не удалось загрузить шаблон.");});return()=>{cancelled=true;};},[id]);
 const spec=tree?sourceSpec(tree.checklist.source_spec):null;
 return <div className={styles.checklist}><div className={styles.managerSourceHeader}><div><strong>{tree?.checklist.title??"Шаблон тайной проверки"}</strong><p className={styles.fieldNote}>Источник и формулы сохранены. Для изменения методики требуется согласованное обновление исходного шаблона.</p>{spec&&<a href={spec.sourceUrl} target="_blank" rel="noreferrer">Исходная вкладка ↗</a>}</div><Button onClick={onClose}>Назад</Button></div>{error?<p>{error}</p>:!tree?<p>Загрузка…</p>:<ManagerSourceFields tree={tree} answers={{}}/>}{spec&&<details className={styles.managerCriteria}><summary>Исходные поля, формулы и легенда</summary><div className={styles.managerText}>{spec.headers.filter(Boolean).join("\n")}</div><p className={styles.managerText}>{spec.totalFormula}</p>{spec.metrics.map((m,i)=><p key={i} className={styles.managerText}>{m.label}{"\n"}{m.formula}</p>)}{spec.legend.map((l,i)=><p key={i} className={styles.managerText}>{l}</p>)}</details>}</div>;
}
