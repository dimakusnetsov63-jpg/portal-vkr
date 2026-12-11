import type { QualityReportRow, QualityReviewMetricsRow, QualityReviewRow, QualityScoreRow } from "@/lib/supabase/quality.types";

/**
 * Свод строк отчёта в показатели над реестром.
 *
 * Вынесено из `QualitySection.tsx` не ради чистоты: расчёт жил внутри
 * `useMemo` и поэтому не покрывался ничем, а ошибка в нём (BUG-03 аудита)
 * тихо искажала цифру на главном экране раздела.
 *
 * Суть ошибки была в весе. `avg_total` считается базой **без** строк с
 * пустым итогом, а взвешивали его на `reviews_count`, который такие строки
 * включает. Пока итог есть у всех — сходится; одна проверка без итога — и
 * общий средний уезжает. Правильный вес — `scored_count`.
 *
 * Почему итог вообще бывает пустым: он равен `null`, когда считать было не
 * из чего — все пункты «не применимо» либо единственный блок выключен
 * переключателем. Ноль на этом месте означал бы «всё провалено», см.
 * ADR-006.
 */

export interface QualitySummary {
  /** Проверки, попавшие в выборку. */
  reviews: number;
  /** Сколько из них дали числовой итог — знаменатель среднего. */
  scored: number;
  /** Сотрудников, по которым есть хотя бы одна проверка. */
  employees: number;
  /** Средний итог по оценённым проверкам; `null` — оценивать нечего. */
  average: number | null;
  cases: number;
  critical: number;
}

/** Округление до сотых — как в `round(x, 2)` на стороне базы. */
function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function summarizeReport(rows: QualityReportRow[]): QualitySummary {
  let reviews = 0;
  let scored = 0;
  let cases = 0;
  let critical = 0;
  let weighted = 0;

  const employees = new Set<string>();

  for (const row of rows) {
    const rowReviews = Number(row.reviews_count);
    const rowScored = Number(row.scored_count);

    reviews += rowReviews;
    scored += rowScored;
    cases += Number(row.cases_count);
    critical += Number(row.critical_count);
    employees.add(row.employee_name);

    // Строка без единого числового итога в среднее не входит вовсе — ни
    // значением, ни весом.
    if (row.avg_total !== null && rowScored > 0) {
      weighted += Number(row.avg_total) * rowScored;
    }
  }

  return {
    reviews,
    scored,
    employees: employees.size,
    average: scored === 0 ? null : round2(weighted / scored),
    cases,
    critical,
  };
}

export function reviewEmployeeKey(row: Pick<QualityReviewMetricsRow, "quality_employee_id" | "employee_name">): string {
  return row.quality_employee_id ? "id:" + row.quality_employee_id : "name:" + row.employee_name;
}

/** Последнее сохранённое название среди оценённых блоков выбранного периода. */
export function blockSnapshotTitles(
  reviews: Pick<QualityReviewRow, "id" | "group_scores">[],
  answers: Pick<QualityScoreRow, "review_id" | "group_id" | "group_title">[],
): Map<string, string> {
  // Реестр уже отсортирован от новых проверок к старым.
  const reviewOrder = new Map(reviews.map((row, index) => [row.id, index]));
  const selected = new Map<string, { index: number; title: string }>();
  for (const answer of answers) {
    const index = reviewOrder.get(answer.review_id);
    if (index === undefined || !Number.isFinite(reviews[index].group_scores?.[answer.group_id])) continue;
    const title = answer.group_title.trim();
    const previous = selected.get(answer.group_id);
    if (title && (!previous || index < previous.index)) {
      selected.set(answer.group_id, { index, title });
    }
  }
  return new Map([...selected].map(([id, { title }]) => [id, title]));
}

export function summarizeReviewMetrics(rows: QualityReviewMetricsRow[]): QualitySummary {
  const employees = new Set<string>();
  let scored = 0;
  let total = 0;
  let cases = 0;
  let critical = 0;
  for (const row of rows) {
    employees.add(reviewEmployeeKey(row));
    if (row.is_case) cases++;
    if (row.status !== "completed") continue;
    if (row.has_critical) critical++;
    if (row.total_score === null) continue;
    scored++;
    total += Number(row.total_score);
  }
  return {
    reviews: rows.length,
    scored,
    employees: employees.size,
    average: scored ? round2(total / scored) : null,
    cases,
    critical,
  };
}
