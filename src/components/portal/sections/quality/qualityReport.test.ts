import { describe, expect, it } from "vitest";
import type { QualityReportRow, QualityReviewMetricsRow } from "@/lib/supabase/quality.types";
import { blockSnapshotTitles, reviewEmployeeKey, summarizeReport, summarizeReviewMetrics } from "./qualityReport";

describe("названия блоков в исторической сводке", () => {
  it("берёт название из последней оценённой проверки независимо от порядка ответов", () => {
    const reviews = [
      { id: "newest", group_scores: { group: null } },
      { id: "new", group_scores: { group: 0 } },
      { id: "old", group_scores: { group: 50 } },
    ];
    const answers = [
      { review_id: "old", group_id: "group", group_title: "Прежнее название" },
      { review_id: "newest", group_id: "group", group_title: "Без оценки" },
      { review_id: "new", group_id: "group", group_title: "Новое название" },
    ];
    expect(blockSnapshotTitles(reviews, answers).get("group")).toBe("Новое название");
    expect(blockSnapshotTitles(reviews.slice(2), answers).get("group")).toBe("Прежнее название");
  });
});

function row(overrides: Partial<QualityReportRow> = {}): QualityReportRow {
  return {
    employee_name: "Иванов Иван",
    project: "Самокат",
    reviews_count: 1,
    scored_count: 1,
    avg_total: 100,
    cases_count: 0,
    critical_count: 0,
    ...overrides,
  };
}

describe("summarizeReport — показатели над реестром", () => {
  it("суммирует проверки, кейсы, критические ошибки и считает сотрудников", () => {
    const summary = summarizeReport([
      row({ employee_name: "Иванов Иван", reviews_count: 3, scored_count: 3, cases_count: 1 }),
      row({ employee_name: "Петров Пётр", reviews_count: 2, scored_count: 2, critical_count: 1 }),
      // Тот же человек на другом проекте — сотрудник один, строк две.
      row({ employee_name: "Иванов Иван", project: "Купер", reviews_count: 1, scored_count: 1 }),
    ]);

    expect(summary.reviews).toBe(6);
    expect(summary.employees).toBe(2);
    expect(summary.cases).toBe(1);
    expect(summary.critical).toBe(1);
  });

  it("взвешивает средний по числу оценённых проверок", () => {
    // 90% по двум проверкам и 60% по одной → (90×2 + 60×1) / 3 = 80.
    const summary = summarizeReport([
      row({ reviews_count: 2, scored_count: 2, avg_total: 90 }),
      row({ employee_name: "Петров Пётр", reviews_count: 1, scored_count: 1, avg_total: 60 }),
    ]);

    expect(summary.average).toBe(80);
    expect(summary.scored).toBe(3);
  });

  it("BUG-03: вес берётся из scored_count, а не из reviews_count", () => {
    // У первого сотрудника пять завершённых проверок, но итог дали только
    // две — остальные три «не применимо» целиком. Верный ответ:
    // (90×2 + 60×2) / 4 = 75. Взвешивание на reviews_count дало бы
    // (90×5 + 60×2) / 7 ≈ 81.43 — завышение почти на семь пунктов.
    const summary = summarizeReport([
      row({ reviews_count: 5, scored_count: 2, avg_total: 90 }),
      row({ employee_name: "Петров Пётр", reviews_count: 2, scored_count: 2, avg_total: 60 }),
    ]);

    expect(summary.average).toBe(75);
    expect(summary.reviews).toBe(7);
    expect(summary.scored).toBe(4);
  });

  it("строка без единого итога не влияет ни значением, ни весом", () => {
    const summary = summarizeReport([
      row({ reviews_count: 2, scored_count: 2, avg_total: 80 }),
      row({ employee_name: "Петров Пётр", reviews_count: 3, scored_count: 0, avg_total: null }),
    ]);

    expect(summary.average).toBe(80);
    expect(summary.reviews).toBe(5);
    expect(summary.scored).toBe(2);
  });

  it("когда ни одна проверка не дала итога — средний null, а не ноль", () => {
    const summary = summarizeReport([
      row({ reviews_count: 4, scored_count: 0, avg_total: null }),
      row({ employee_name: "Петров Пётр", reviews_count: 1, scored_count: 0, avg_total: null }),
    ]);

    expect(summary.average).toBeNull();
    expect(summary.reviews).toBe(5);
    expect(summary.scored).toBe(0);
  });

  it("пустой отчёт даёт нули и null, без NaN", () => {
    const summary = summarizeReport([]);

    expect(summary).toEqual({
      reviews: 0,
      scored: 0,
      employees: 0,
      average: null,
      cases: 0,
      critical: 0,
    });
    expect(Number.isNaN(summary.average as number)).toBe(false);
  });

  it("округляет средний до сотых, как база", () => {
    // (100×1 + 0×2) / 3 = 33.333… → 33.33
    const summary = summarizeReport([
      row({ reviews_count: 1, scored_count: 1, avg_total: 100 }),
      row({ employee_name: "Петров Пётр", reviews_count: 2, scored_count: 2, avg_total: 0 }),
    ]);

    expect(summary.average).toBe(33.33);
  });

  it("терпит строковые числа: PostgREST отдаёт bigint и numeric строками", () => {
    const summary = summarizeReport([
      {
        employee_name: "Иванов Иван",
        project: "Самокат",
        reviews_count: "4" as unknown as number,
        scored_count: "2" as unknown as number,
        avg_total: "75.50" as unknown as number,
        cases_count: "1" as unknown as number,
        critical_count: "0" as unknown as number,
      },
    ]);

    expect(summary.reviews).toBe(4);
    expect(summary.scored).toBe(2);
    expect(summary.cases).toBe(1);
    expect(summary.average).toBe(75.5);
  });
});

describe("показатели менеджеров и координаторов", () => {
  const completed: QualityReviewMetricsRow = {
    city: null, reviewer_name: "Проверяющий", status: "completed", total_score: 80,
    is_case: false, has_critical: false, employee_name: "Иванова Анна", quality_employee_id: "one",
  };

  it("связывает варианты ФИО одного сотрудника и разделяет людей с одинаковыми ФИО", () => {
    const renamed = { ...completed, employee_name: "Петрова Анна", total_score: 0 };
    const namesake = { ...completed, quality_employee_id: "two", total_score: null };
    expect(reviewEmployeeKey(renamed)).toBe(reviewEmployeeKey(completed));
    expect(reviewEmployeeKey(namesake)).not.toBe(reviewEmployeeKey(completed));
    expect(summarizeReviewMetrics([completed, renamed, namesake])).toMatchObject({
      reviews: 3, employees: 2, scored: 2, average: 40,
    });
  });

  it("до применения справочника группирует записи без ID по имени", () => {
    const old = { ...completed, quality_employee_id: undefined };
    expect(summarizeReviewMetrics([old, { ...old, quality_employee_id: null }]).employees).toBe(1);
    expect(reviewEmployeeKey(old)).not.toBe(reviewEmployeeKey(completed));
  });

  it("черновики входят в количество строк, но не влияют на средний балл", () => {
    const draft = { ...completed, status: "draft", total_score: 100, has_critical: true };
    expect(summarizeReviewMetrics([completed, draft])).toEqual({
      reviews: 2, employees: 1, scored: 1, average: 80, cases: 0, critical: 0,
    });
  });
});
