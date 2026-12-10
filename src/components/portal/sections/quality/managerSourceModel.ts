import type {Json} from "@/lib/supabase/database.types";
import type {QualityChecklistRow,QualityChecklistTree,QualityDepartment} from "@/lib/supabase/quality.types";
export interface SourceRule {
 row:number; number:string|number; criteria:string; pointsLabel:string; yesPoints:number; partialPoints:number; allowed:string[];
}
export interface LegacyRule {divisor:number;terms:{fromRow:number;toRow:number;answer:string;points:number}[]}
export interface SourceMetric {label:string;kind:"item"|"block";row?:number;block?:number;formula:string;rule?:LegacyRule}
export interface SourceSpec {historical?:boolean;sourceUrl:string;sheet:string;sourceProject:string;hiddenTest:boolean;totalFormula:string;headers:string[];metrics:SourceMetric[];legend:string[];blockMax:number[]}
export interface ManagerDetails {historical?:boolean;source_sheet?:string;source_key?:string;evidence:string;strengths:string;weaknesses:string;conclusion:string;template_title?:string;source_url?:string;metrics?:{label:string;kind:"item"|"block";value:number|null}[]}
export type ManagerAnswer={value:0|1|2|null;note:string};
export type ManagerAnswers=Record<string,ManagerAnswer>;
export const emptyDetails:ManagerDetails={evidence:"",strengths:"",weaknesses:"",conclusion:""};
export function sourceSpec(value:Json|null):SourceSpec|null{
 if(!value||typeof value!=="object"||Array.isArray(value)||typeof value.sourceUrl!=="string"||!Array.isArray(value.blockMax))return null;
 return value as unknown as SourceSpec;
}
export function sourceRule(value:Json|null):SourceRule|null{
 if(!value||typeof value!=="object"||Array.isArray(value)||typeof value.yesPoints!=="number")return null;
 return value as unknown as SourceRule;
}
export function managerDetails(value:Json|null):ManagerDetails{
 if(!value||typeof value!=="object"||Array.isArray(value))return {...emptyDetails};
 return {...emptyDetails,...value} as unknown as ManagerDetails;
}
export function sourceTemplates(rows:QualityChecklistRow[],project?:string,department:QualityDepartment="manager"){
 return rows.filter(r=>r.department===department&&!r.archived_at&&!!sourceSpec(r.source_spec)&&(!project||r.project===project));
}
export function sourceScore(tree:QualityChecklistTree|null,answers:ManagerAnswers){
 const groups=(tree?.groups??[]).map(({group,items})=>{
  const max=items.reduce((n,i)=>n+i.weight,0);
  const earned=items.reduce((n,i)=>{const v=answers[i.id]?.value;return n+(v===2?i.weight:v===1?(sourceRule(i.source_rule)?.partialPoints??0):0);},0);
  const unanswered=items.filter(i=>answers[i.id]?.value==null).length;
  return {id:group.id,max,earned,percent:max?Math.round(10000*earned/max)/100:null,unanswered};
 });
 const total=groups.reduce((n,g)=>n+g.earned,0);
 return {groups,total,maximum:groups.reduce((n,g)=>n+g.max,0),unanswered:groups.reduce((n,g)=>n+g.unanswered,0)};
}
export function evidenceLinks(text:string){return [...new Set(text.match(/https?:\/\/[^\s<>"']+/gi)??[])];}

/** Original spreadsheet diagnostics, separate from normalized live group scores. */
export function legacyMetric(rule:LegacyRule, rows:ReadonlyMap<number,number|null>):number|null{
 if(!Number.isFinite(rule.divisor)||rule.divisor<=0)return null;
 let result=0;
 for(const t of rule.terms){
  if(!Number.isInteger(t.fromRow)||!Number.isInteger(t.toRow)||t.fromRow<1||t.toRow<t.fromRow||t.toRow-t.fromRow>1000)return null;
  for(let row=t.fromRow;row<=t.toRow;row++){
   if(!rows.has(row))return null;
   const value=rows.get(row);
   if(value===(t.answer==="Да"?2:t.answer==="Частично"?1:t.answer==="Нет"?0:-1))result+=t.points;
  }
 }
 return result/rule.divisor;
}
export function sourceMetricPreview(tree:QualityChecklistTree,answers:ManagerAnswers){
 const spec=sourceSpec(tree.checklist.source_spec);const score=sourceScore(tree,answers);const items=tree.groups.flatMap(g=>g.items);
 const rows=new Map<number,number|null>();
 for(const item of items){const row=sourceRule(item.source_rule)?.row;if(row!==undefined)rows.set(row,answers[item.id]?.value??null);}
 return (spec?.metrics??[]).map(m=>{
  if(m.rule){const value=legacyMetric(m.rule,rows);return {...m,value:value===null?null:Math.round(value*(m.kind==="block"?10000:100))/100};}
  const item=items.find(i=>sourceRule(i.source_rule)?.row===m.row);const v=item?answers[item.id]?.value:null;
  return {...m,value:m.kind==="block"?score.groups[m.block??-1]?.percent??null:v===2?1:v===1?0.5:0};
 });
}
