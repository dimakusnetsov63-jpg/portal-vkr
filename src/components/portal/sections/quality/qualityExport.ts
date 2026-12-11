import type ExcelJS from "exceljs";
import { getChecklistTree, listChecklists, listCriterionAnswers, listReviews, type QualityCriterionAnswer } from "@/lib/supabase/qualityRepo";
import type { Json } from "@/lib/supabase/database.types";
import type { QualityDepartment, QualityReviewRow } from "@/lib/supabase/quality.types";

const DEPARTMENTS: Array<{ id: QualityDepartment; sheet: string }> = [
  { id: "recruiter", sheet: "Рекрутеры" },
  { id: "manager", sheet: "Менеджеры" },
  { id: "coordinator", sheet: "Координаторы" },
];

export interface QualityExportDataset {
  department: QualityDepartment;
  reviews: QualityReviewRow[];
  answers: QualityCriterionAnswer[];
  columnSeeds?: QualityCriterionAnswer[];
}

interface CriterionColumn { key: string; group: string; title: string }
interface BlockColumn { key: string; title: string }

function details(value: Json | null | undefined): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function sourcePoints(answer: QualityCriterionAnswer): number | null {
  if (answer.value === null) return null;
  const rule = details(answer.source_rule);
  if (typeof rule.yesPoints !== "number") return answer.value;
  if (answer.value === 2) return rule.yesPoints;
  if (answer.value === 1) return typeof rule.partialPoints === "number" ? rule.partialPoints : 0;
  return 0;
}

function criterionKey(answer: Pick<QualityCriterionAnswer, "group_title" | "item_title">): string {
  return JSON.stringify([answer.group_title.trim(), answer.item_title.trim()]);
}

function uniqueColumns(answers: QualityCriterionAnswer[]): { blocks: BlockColumn[]; criteria: CriterionColumn[] } {
  const blockMap = new Map<string, BlockColumn>();
  const criterionMap = new Map<string, CriterionColumn>();
  for (const answer of answers) {
    const blockKey = answer.group_title.trim();
    if (!blockMap.has(blockKey)) blockMap.set(blockKey, { key: blockKey, title: answer.group_title });
    const key = criterionKey(answer);
    if (!criterionMap.has(key)) criterionMap.set(key, { key, group: answer.group_title, title: answer.item_title });
  }
  return {
    blocks: [...blockMap.values()].sort((a, b) => a.title.localeCompare(b.title, "ru")),
    criteria: [...criterionMap.values()].sort((a, b) => a.group.localeCompare(b.group, "ru") || a.title.localeCompare(b.title, "ru")),
  };
}

function addSheet(workbook: ExcelJS.Workbook, dataset: QualityExportDataset, sheetName: string) {
  const sheet = workbook.addWorksheet(sheetName, { views: [{ state: "frozen", ySplit: 1, xSplit: 6 }] });
  const { blocks, criteria } = uniqueColumns([...dataset.answers, ...(dataset.columnSeeds ?? [])]);
  const fixed = [
    ["review_date", "Дата проверки"], ["employee_name", "Сотрудник"], ["project", "Проект"],
    ["city", "Город"], ["reviewer_name", "Проверяющий"], ["number", "№ проверки / CRM-лид"],
    ["kind", "Вид проверки"], ["total_score", "Итоговый балл"], ["status", "Статус"],
    ["call_date", "Дата звонка"], ["position", "Должность"], ["violation", "Нарушение"],
    ["objection", "Возражение"], ["recommendations", "Рекомендации"], ["evidence", "Доказательство / ссылка"],
    ["strengths", "Сильные стороны"], ["weaknesses", "Слабые стороны"], ["conclusion", "Вывод"],
  ] as const;
  sheet.columns = [
    ...fixed.map(([key, header]) => ({ key, header, width: Math.max(14, Math.min(34, header.length + 4)) })),
    ...blocks.map((block, index) => ({ key: "block_" + index, header: "Блок · " + block.title + ", %", width: 24 })),
    ...criteria.map((criterion, index) => ({ key: "criterion_" + index, header: criterion.group + " · " + criterion.title, width: 34 })),
  ];
  const byReview = new Map<string, Map<string, number | null>>();
  const blockIdsByReview = new Map<string, Map<string, string>>();
  for (const answer of dataset.answers) {
    let values = byReview.get(answer.review_id);
    if (!values) { values = new Map(); byReview.set(answer.review_id, values); }
    values.set(criterionKey(answer), sourcePoints(answer));
    let blockNames = blockIdsByReview.get(answer.review_id);
    if (!blockNames) { blockNames = new Map(); blockIdsByReview.set(answer.review_id, blockNames); }
    blockNames.set(answer.group_id, answer.group_title.trim());
  }
  for (const review of dataset.reviews) {
    const manager = details(review.manager_details);
    const row: Record<string, unknown> = {
      review_date: review.review_date,
      employee_name: review.employee_name,
      project: review.project,
      city: review.city ?? "",
      reviewer_name: review.reviewer_name,
      number: review.department === "recruiter" ? review.crm_lead_id ?? "" : review.review_number ?? "",
      kind: review.kind,
      total_score: review.total_score,
      status: review.status,
      call_date: review.call_date ?? "",
      position: review.position ?? "",
      violation: review.violation ?? "",
      objection: review.objection ?? "",
      recommendations: review.recommendations ?? "",
      evidence: typeof manager.evidence === "string" ? manager.evidence : "",
      strengths: typeof manager.strengths === "string" ? manager.strengths : "",
      weaknesses: typeof manager.weaknesses === "string" ? manager.weaknesses : "",
      conclusion: typeof manager.conclusion === "string" ? manager.conclusion : "",
    };
    const blockNames = blockIdsByReview.get(review.id);
    const blockValues = new Map<string, number | null>();
    for (const [groupId, score] of Object.entries(review.group_scores ?? {})) {
      const title = blockNames?.get(groupId);
      if (title) blockValues.set(title, score);
    }
    blocks.forEach((block, index) => { row["block_" + index] = blockValues.get(block.key) ?? null; });
    const values = byReview.get(review.id);
    criteria.forEach((criterion, index) => { row["criterion_" + index] = values?.get(criterion.key) ?? null; });
    sheet.addRow(row);
  }
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(1, sheet.rowCount), column: sheet.columnCount } };
  sheet.getRow(1).font = { bold: true };
  sheet.getRow(1).alignment = { vertical: "middle", wrapText: true };
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber > 1) row.alignment = { vertical: "top", wrapText: true };
  });
  return sheet;
}

export async function buildQualityWorkbook(datasets: QualityExportDataset[]): Promise<ExcelJS.Workbook> {
  const { default: ExcelJSImport } = await import("exceljs");
  const workbook = new ExcelJSImport.Workbook();
  workbook.creator = "Портал ВКР";
  workbook.created = new Date();
  for (const department of DEPARTMENTS) {
    const dataset = datasets.find(item => item.department === department.id) ?? { department: department.id, reviews: [], answers: [] };
    addSheet(workbook, dataset, department.sheet);
  }
  return workbook;
}

async function loadDepartment(department: QualityDepartment, dateFrom: string, dateTo: string, signal: AbortSignal): Promise<QualityExportDataset> {
  const reviews: QualityReviewRow[] = [];
  for (let offset = 0;;) {
    const page = await listReviews({ department, dateFrom, dateTo, status: "completed" }, 200, offset, signal);
    reviews.push(...page.rows);
    offset += page.rows.length;
    if (!page.rows.length || offset >= page.total) break;
  }
  const [answers, checklists] = await Promise.all([
    listCriterionAnswers(reviews.map(review => review.id), signal),
    listChecklists(department),
  ]);
  const trees = await Promise.all(checklists.map(checklist => getChecklistTree(checklist.id)));
  const columnSeeds: QualityCriterionAnswer[] = trees.flatMap(tree =>
    tree.groups.flatMap(({ group, items }) =>
      items.map(item => ({
        review_id: "",
        item_id: item.id,
        item_title: item.title,
        group_id: group.id,
        group_title: group.title,
        group_sort_order: group.sort_order,
        item_sort_order: item.sort_order,
        source_rule: item.source_rule,
        value: null,
      })),
    ),
  );
  return { department, reviews, answers, columnSeeds };
}

export async function exportQualityXlsx(dateFrom: string, dateTo: string): Promise<void> {
  const request = new AbortController();
  const datasets = await Promise.all(DEPARTMENTS.map(item => loadDepartment(item.id, dateFrom, dateTo, request.signal)));
  const workbook = await buildQualityWorkbook(datasets);
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `ОКК_${dateFrom}_${dateTo}.xlsx`;
  anchor.click();
  URL.revokeObjectURL(url);
}
