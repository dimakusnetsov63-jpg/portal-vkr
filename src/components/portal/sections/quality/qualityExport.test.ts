import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import type { QualityReviewRow } from "@/lib/supabase/quality.types";
import { buildQualityWorkbook, type QualityExportDataset } from "./qualityExport";

function review(id:string, department:"recruiter"|"manager"|"coordinator", project:string, groups:Record<string,number|null>):QualityReviewRow {
  return { id, department, project, employee_name:"Иванов Иван", reviewer_name:"Петров Пётр", review_date:"2026-12-01", kind:"call", status:"completed", total_score:75, group_scores:groups, city:"Москва", review_number:"Q-1", crm_lead_id:123, manager_details:{evidence:"https://example.test",strengths:"Сильная сторона",weaknesses:"Зона роста",conclusion:"Вывод"}, call_date:null,call_type:null,case_comment:null,checklist_id:"c",checklist_version:1,created_at:"2026-12-01",created_by:null,created_by_login:null,crm_comment:null,employee_user_id:null,handling_speed:null,has_critical:false,import_id:null,is_case:false,is_target:null,objection:null,outbound_calls:null,position:null,recommendations:"Рекомендация",updated_at:"2026-12-01",updated_by:null,updated_by_login:null,version:1,violation:null,archived_at:null } as QualityReviewRow;
}
function answer(review_id:string, group_id:string, group_title:string, item_title:string, value:number, source_rule:unknown=null) {
  return { review_id,item_id:group_id+item_title,item_title,group_id,group_title,group_sort_order:0,item_sort_order:0,value,source_rule } as never;
}
describe("quality xlsx export",()=>{
  it("делает три листа, объединяет критерии и оставляет отсутствующие пустыми",async()=>{
    const datasets:QualityExportDataset[]=[
      {department:"recruiter",reviews:[review("r1","recruiter","A",{"g1":80}),review("r2","recruiter","B",{"g2":60})],answers:[answer("r1","g1","Коммуникация","Приветствие",2),answer("r2","g2","Коммуникация","Комментарий",1)]},
      {department:"manager",reviews:[review("m1","manager","A",{"gm":75})],answers:[answer("m1","gm...[truncated]