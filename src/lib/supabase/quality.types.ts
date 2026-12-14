import type { Database } from "./database.types";

/**
 * Типы раздела «Контроль качества» (TASK-013).
 *
 * Пять таблиц: шаблон (`quality_checklists`) → блок
 * (`quality_checklist_groups`) → пункт (`quality_checklist_items`), и
 * отдельно заполненная проверка (`quality_reviews`) с ответами по пунктам
 * (`quality_review_scores`).
 *
 * ⚠️ Миграции `20260818100000`…`20260818100700` к боевой БД **не
 * применялись**, а `database.types.ts` для них правился руками (штатная
 * `supabase gen types` требует применённой схемы). После применения типы
 * нужно регенерировать и сверить — пункт зафиксирован в
 * `docs/database/migrations.md` и в `docs/tasks/current.md`.
 *
 * `group_scores` в сгенерированном типе — `Json` (так типизируется любая
 * jsonb-колонка). Приложение всегда читает оттуда одну форму
 * «id блока → процент или null», поэтому `QualityReviewRow` переопределяет
 * это поле поверх сгенерированного — тот же приём, что у
 * `rates.extras` и `addresses.document_links`.
 */

type ChecklistsTable = Database["public"]["Tables"]["quality_checklists"];
type GroupsTable = Database["public"]["Tables"]["quality_checklist_groups"];
type ItemsTable = Database["public"]["Tables"]["quality_checklist_items"];
type ReviewsTable = Database["public"]["Tables"]["quality_reviews"];
type ScoresTable = Database["public"]["Tables"]["quality_review_scores"];

/** Вид проверки: чек-лист звонка целиком или проверка лида с самоотказом. */
export type QualityKind = "call" | "refusal";
export type QualityDepartment = "recruiter" | "manager" | "coordinator";

/**
 * Шкала пункта. `yes_no` — не оценка, а переключатель блока: отвечает на
 * вопрос «возражение было?» и при «Нет» выключает весь свой блок.
 */
export type QualityItemScale = "0-1-2" | "0-2" | "yes_no";

export type QualityCallType = "incoming" | "outgoing" | "no_answer";

export type QualityReviewStatus = "draft" | "completed";

/** Проценты по блокам на момент сохранения: id блока → процент или null. */
export type QualityGroupScores = Record<string, number | null>;

export type QualityChecklistRow = ChecklistsTable["Row"];
export type QualityChecklistInsert = ChecklistsTable["Insert"];
export type QualityChecklistUpdate = ChecklistsTable["Update"];

export type QualityGroupRow = GroupsTable["Row"];
export type QualityGroupInsert = GroupsTable["Insert"];
export type QualityGroupUpdate = GroupsTable["Update"];

export type QualityItemRow = ItemsTable["Row"];
export type QualityItemInsert = ItemsTable["Insert"];
export type QualityItemUpdate = ItemsTable["Update"];

export type QualityReviewRow = Omit<ReviewsTable["Row"], "group_scores"> & {
  group_scores: QualityGroupScores;
  /** Может отсутствовать до применения миграции справочника. */
  quality_employee_id?: string | null;
};

export type QualityReviewMetricsRow = Pick<QualityReviewRow,
  "employee_name" | "quality_employee_id" | "city" | "reviewer_name" |
  "status" | "total_score" | "is_case" | "has_critical"
>;

export type QualitySummaryRow = QualityReviewMetricsRow & Pick<QualityReviewRow,
  "id" | "version" | "review_date" | "project" | "group_scores"
>;

export type QualityScoreRow = ScoresTable["Row"];

/** Шаблон целиком — то, с чем работает и форма проверки, и редактор шаблонов. */
export interface QualityChecklistTree {
  checklist: QualityChecklistRow;
  groups: Array<{
    group: QualityGroupRow;
    items: QualityItemRow[];
  }>;
}

/** Ответ по одному пункту в форме проверки. */
export interface QualityAnswer {
  itemId: string;
  /** 0/1/2; у переключателя 1 = «Да», 0 = «Нет». null — пункт не заполнен. */
  value: number | null;
  isNa: boolean;
  note?: string | null;
}

/** Проверка вместе с ответами — то, что открывается в карточке. */
export interface QualityReviewWithScores {
  review: QualityReviewRow;
  scores: QualityScoreRow[];
}

/** Фильтры реестра. Пустое поле = «не фильтровать». */
export interface QualityReviewFilters {
  department?: QualityDepartment;
  project?: string;
  employeeName?: string;
  city?: string;
  reviewer?: string;
  kind?: QualityKind;
  status?: QualityReviewStatus;
  dateFrom?: string;
  dateTo?: string;
  onlyCases?: boolean;
  /** Показывать архивные вместо активных. По умолчанию реестр их скрывает. */
  showArchived?: boolean;
  search?: string;
}

/**
 * Строка разреза по блокам из `portal_quality_report_by_group` — того
 * самого отчёта, который в Excel назывался «Сводная по рекрутерам».
 *
 * `avg_percent = null` при `scored_count = 0` — законное состояние: по
 * этому блоку ни одна проверка не дала числа (все пункты «не применимо»
 * либо блок был выключен переключателем). Блок при этом из выдачи не
 * исчезает: «оценок нет» и «блока не существует» — разные вещи.
 */
export interface QualityGroupReportRow {
  employee_name: string;
  group_id: string;
  group_title: string;
  group_sort_order: number;
  counts_in_total: boolean;
  reviews_count: number;
  scored_count: number;
  avg_percent: number | null;
}

/** Строка помесячной динамики из `portal_quality_report_by_month`. */
export interface QualityMonthRow {
  /** Первое число месяца — группировка идёт по `date_trunc`. */
  month: string;
  kind: string;
  reviews_count: number;
  scored_count: number;
  avg_total: number | null;
}

/** Строка статистики возражений из `portal_quality_objection_stats`. */
export interface QualityObjectionRow {
  objection: string;
  reviews_count: number;
  scored_count: number;
  avg_total: number | null;
}

/** Строка распределения из `portal_quality_score_distribution`. */
export interface QualityBucketRow {
  bucket: string;
  bucket_order: number;
  reviews_count: number;
}

/** Строка сводки из `portal_quality_report`. */
export interface QualityReportRow {
  employee_name: string;
  project: string;
  reviews_count: number;
  /**
   * Сколько из них дали числовой итог. Отличается от `reviews_count`, когда
   * у проверки нечего было считать (все пункты «н/д» либо блок выключен
   * переключателем). Это знаменатель среднего — взвешивать на
   * `reviews_count` нельзя, см. qualityReport.ts.
   */
  scored_count: number;
  avg_total: number | null;
  cases_count: number;
  critical_count: number;
}
