import type ExcelJS from "exceljs";
import { listCriterionAnswers, listReviews, type QualityCriterionAnswer } from "@/lib/supabase/qualityRepo";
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
    if (!criterionMap.has(...[truncated]    }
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
  const answers = await listCriterionAnswers(reviews.map(review => review.id), signal);
  return { department, reviews, answers };
}

export async function exportQualityXlsx(dateFrom: string, dateTo: string): Promise<void> {
  const request = new AbortController();
  const datasets = await Promise.all(DEPARTMENTS.map(item => loadDepart...[truncated]