import { createClient } from "./client";
import type {
  QualityAnswer,
  QualityBucketRow,
  QualityGroupReportRow,
  QualityMonthRow,
  QualityObjectionRow,
  QualityChecklistRow,
  QualityChecklistTree,
  QualityGroupRow,
  QualityItemRow,
  QualityKind,
  QualityDepartment,
  QualityReportRow,
  QualityReviewFilters,
  QualityReviewMetricsRow,
  QualitySummaryRow,
  QualityReviewRow,
  QualityReviewWithScores,
  QualityScoreRow,
} from "./quality.types";

/**
 * Слой доступа к данным раздела «Контроль качества» (TASK-013).
 *
 * Два отличия от остальных репозиториев портала, оба намеренные:
 *
 * 1. **Серверная пагинация.** `listReviews` отдаёт страницу и общее число
 *    строк, а не весь реестр: в исходной таблице за один июнь 2026 — 2765
 *    проверок. Загружать это в браузер целиком (как делают «Кандидаты», см.
 *    BLOCK-2 в backlog) значило бы повторить известную ошибку в новом коде.
 *
 * 2. **Запись проверок только через RPC.** У `quality_reviews` нет
 *    INSERT/UPDATE-политик и грантов вовсе — `portal_save_quality_review`
 *    пересчитывает проценты по ответам и пишет их сама. Прямой upsert из
 *    браузера позволил бы прислать любой итог мимо проставленных баллов.
 *    Шаблоны, наоборот, редактируются обычным CRUD: у них нет производных
 *    значений.
 */

/**
 * Ошибка Supabase как настоящий `Error`.
 *
 * supabase-js возвращает `error` простым объектом, не экземпляром `Error`.
 * Интерфейс раздела проверяет `instanceof Error` и в противном случае
 * показывает общий текст — так «Недостаточно прав», «Проверку нельзя
 * завершить…» и сбой сети сливались в одно «Не удалось сохранить проверку»,
 * и понять причину было нельзя (тот же приём, что `toErrorMessage` в
 * импорте потребности).
 */
function toError(error: { message?: string | null }): Error {
  const message = error.message?.trim() ?? "";
  // Сбой сети supabase-js заворачивает в «TypeError: Failed to fetch» —
  // пользователю это ничего не говорит.
  if (/Failed to fetch|NetworkError|Load failed/i.test(message)) {
    return new Error("Нет связи с сервером. Проверьте интернет и повторите — введённые данные не потеряны.");
  }
  return new Error(message || "Ошибка сервера без описания");
}

/** Форма jsonb-колонки `group_scores` — см. quality.types.ts. */
function asReviewRow(row: unknown): QualityReviewRow {
  return row as QualityReviewRow;
}

/** Активные шаблоны, свежие сверху. Архивные не отдаются — они не выбираются в форме. */
export async function listChecklists(department: QualityDepartment = "recruiter"): Promise<QualityChecklistRow[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("quality_checklists")
    .select("*")
    .eq("department", department)
    .is("archived_at", null)
    .order("kind", { ascending: true })
    .order("project", { ascending: true, nullsFirst: true });
  if (error) throw toError(error);
  return data;
}

/**
 * Шаблон целиком: блоки в порядке `sort_order`, пункты внутри блока — тоже.
 * Архивные блоки и пункты не отдаются: заполнять по ним новую проверку
 * нельзя, а старые проверки читают свои ответы напрямую по `item_id`.
 */
export async function getChecklistTree(checklistId: string): Promise<QualityChecklistTree> {
  const supabase = createClient();

  const [checklistResult, groupsResult, itemsResult] = await Promise.all([
    supabase.from("quality_checklists").select("*").eq("id", checklistId).single(),
    supabase
      .from("quality_checklist_groups")
      .select("*")
      .eq("checklist_id", checklistId)
      .is("archived_at", null)
      .order("sort_order", { ascending: true }),
    supabase
      .from("quality_checklist_items")
      .select("*, quality_checklist_groups!inner(checklist_id)")
      .eq("quality_checklist_groups.checklist_id", checklistId)
      .is("archived_at", null)
      .order("sort_order", { ascending: true }),
  ]);

  if (checklistResult.error) throw toError(checklistResult.error);
  if (groupsResult.error) throw toError(groupsResult.error);
  if (itemsResult.error) throw toError(itemsResult.error);

  const items = itemsResult.data as unknown as QualityItemRow[];
  const byGroup = new Map<string, QualityItemRow[]>();
  for (const item of items) {
    const list = byGroup.get(item.group_id);
    if (list) list.push(item);
    else byGroup.set(item.group_id, [item]);
  }

  return {
    checklist: checklistResult.data,
    groups: (groupsResult.data as QualityGroupRow[]).map((group) => ({
      group,
      items: byGroup.get(group.id) ?? [],
    })),
  };
}

/** Брошено `saveChecklistTree`, когда шаблон успели изменить между открытием и сохранением. */
export class QualityChecklistConflictError extends Error {
  constructor() {
    super("Кто-то уже изменил этот шаблон. Обновите страницу и повторите правку.");
    this.name = "QualityChecklistConflictError";
  }
}

export interface SaveChecklistTreeResult {
  id: string;
  version: number;
}

/**
 * Сохранение шаблона целиком — одной транзакцией, а не пачкой запросов.
 *
 * Правка шаблона перемешивает вставки, обновления и удаления по трём
 * таблицам. Последовательные вызовы PostgREST не атомарны: половина
 * применилась, вторая упала — и шаблон остался в состоянии, которого никто
 * не задумывал. Тот же довод, что у `portal_save_vacancy_project_tree`.
 *
 * `checklistId = null` создаёт шаблон; версия при этом не нужна.
 */
export async function saveChecklistTree(
  checklistId: string | null,
  payload: Record<string, unknown>,
  expectedVersion: number | null,
): Promise<SaveChecklistTreeResult> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("portal_save_quality_checklist_tree", {
    // Генератор типов выводит `p_checklist_id: string`: он не различает
    // «параметр без значения по умолчанию» и «параметр, принимающий null».
    // Функция null принимает намеренно — это и есть создание шаблона. Файл
    // database.types.ts генерируемый, править его руками нельзя (CLAUDE.md
    // §7), поэтому приведение стоит здесь, на одной строке, а не в типах.
    p_checklist_id: checklistId as string,
    p_payload: payload as never,
    p_expected_version: expectedVersion ?? undefined,
  });

  if (error) {
    if (error.message?.includes("version_conflict")) throw new QualityChecklistConflictError();
    throw toError(error);
  }
  return data as unknown as SaveChecklistTreeResult;
}

/** Архивация шаблона и возврат из архива. Обычный UPDATE: производных значений у флага нет. */
export async function setChecklistArchived(checklistId: string, archived: boolean): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase
    .from("quality_checklists")
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .eq("id", checklistId);
  if (error) throw toError(error);
}

/** Все шаблоны, включая архивные — для редактора. Форма проверки берёт только активные. */
export async function listAllChecklists(department: QualityDepartment = "recruiter"): Promise<QualityChecklistRow[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("quality_checklists")
    .select("*")
    .eq("department", department)
    .order("archived_at", { ascending: true, nullsFirst: true })
    .order("kind", { ascending: true })
    .order("project", { ascending: true, nullsFirst: true });
  if (error) throw toError(error);
  return data;
}

export interface ReviewsPage {
  rows: QualityReviewRow[];
  total: number;
}

function quoteFilterValue(value: string) {
  return '"' + value.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
}

function reviewQuery(filters: QualityReviewFilters, columns: string) {
  const supabase = createClient();
  let query = supabase.from("quality_reviews").select(columns, { count: "exact" });
  const department = filters.department ?? "recruiter";

  query = query.eq("department", department);
  if (filters.project) query = query.eq("project", filters.project);
  if (filters.employeeName) query = query.eq("employee_name", filters.employeeName);
  if (filters.city) query = query.eq("city", filters.city);
  if (filters.reviewer) query = query.eq("reviewer_name", filters.reviewer);
  if (filters.kind) query = query.eq("kind", filters.kind);
  if (filters.status) query = query.eq("status", filters.status);
  if (filters.dateFrom) query = query.gte("review_date", filters.dateFrom);
  if (filters.dateTo) query = query.lte("review_date", filters.dateTo);
  if (filters.onlyCases) query = query.eq("is_case", true);
  // Архивные скрыты по умолчанию: ошибочная проверка не должна попадаться
  // на глаза в реестре, но и теряться совсем не должна.
  query = filters.showArchived ? query.not("archived_at", "is", null) : query.is("archived_at", null);
  if (filters.search) {
    const term = filters.search.trim();
    if (department === "recruiter") {
      query = /^\d+$/.test(term)
        ? query.eq("crm_lead_id", Number(term))
        : query.ilike("employee_name", '%' + term + '%');
    } else {
      const literal = term.replace(/[\\_%]/g, "\\$&");
      const name = quoteFilterValue('%' + literal + '%');
      query = query.or('review_number.eq.' + quoteFilterValue(term) + ',employee_name.ilike.' + name);
    }
  }

  query = query
    .order("review_date", { ascending: false })
    .order("created_at", { ascending: false });

  return department === "recruiter" ? query : query.order("id", { ascending: false });
}

/** Страница реестра проверок. */
export async function listReviews(
  filters: QualityReviewFilters,
  limit: number,
  offset: number,
  signal?: AbortSignal,
): Promise<ReviewsPage> {
  const query = reviewQuery(filters, "*").range(offset, offset + limit - 1);
  const { data, error, count } = await (signal ? query.abortSignal(signal) : query);
  if (error) throw toError(error);
  return { rows: (data ?? []).map(asReviewRow), total: count ?? 0 };
}

const metricFields = "employee_name,city,reviewer_name,status,total_score,is_case,has_critical";

/** Одна выборка для показателей и вариантов фильтров, без ответов и снимков чек-листов. */
export function listReviewMetrics(filters: QualityReviewFilters, signal: AbortSignal) {
  return readMetricsPages<QualityReviewMetricsRow>(filters, signal, metricFields);
}

export function listReviewSummary(filters: QualityReviewFilters, signal: AbortSignal) {
  return readMetricsPages<QualitySummaryRow>(filters, signal,
    metricFields + ",id,version,review_date,project,group_scores");
}

async function readMetricsPages<T extends QualityReviewMetricsRow>(
  filters: QualityReviewFilters,
  signal: AbortSignal,
  fields: string,
): Promise<T[]> {
  let columns = fields + ",quality_employee_id";
  const rows: T[] = [];
  const pageSize = 200;
  for (let offset = 0;;) {
    signal.throwIfAborted();
    const fetchPage = () => reviewQuery(filters, columns)
      .range(offset, offset + pageSize - 1)
      .abortSignal(signal);
    let response = await fetchPage();
    if (offset === 0 && response.error?.code === "42703" &&
        response.error.message.includes("quality_employee_id")) {
      columns = fields;
      response = await fetchPage();
    }
    if (response.error) throw toError(response.error);
    const page = (response.data ?? []) as unknown as T[];
    rows.push(...page);
    offset += page.length;
    if (page.length === 0 || (response.count != null ? offset >= response.count : page.length < pageSize)) return rows;
  }
}

export type QualityEmployeeHistoryRow = Pick<QualityReviewRow, "employee_name" | "project">;

/** Только данные для подсказок ФИО, в порядке от новых проверок к старым. */
export async function listQualityEmployeeHistory(
  department: QualityDepartment,
  signal: AbortSignal,
): Promise<QualityEmployeeHistoryRow[]> {
  const rows: QualityEmployeeHistoryRow[] = [];
  const pageSize = 200;
  for (let offset = 0;;) {
    const { data, error, count } = await reviewQuery({ department }, "employee_name,project")
      .range(offset, offset + pageSize - 1)
      .abortSignal(signal);
    if (error) throw toError(error);
    const page = (data ?? []) as unknown as QualityEmployeeHistoryRow[];
    rows.push(...page);
    offset += page.length;
    if (page.length === 0 || (count !== null && offset >= count)) return rows;
  }
}

export type QualityCriterionAnswer = Pick<QualityScoreRow,
  "review_id" | "item_id" | "item_title" | "group_id" | "group_title" | "value"
> & Partial<Pick<QualityScoreRow, "group_sort_order" | "item_sort_order" | "source_rule">>;

/** Имена блоков для старых записей, в которых имя не было сохранено. */
export async function listQualityGroupTitles(ids: string[], signal: AbortSignal): Promise<Map<string, string>> {
  const titles = new Map<string, string>();
  const batchSize = 40;
  const supabase = createClient();
  for (let offset = 0; offset < ids.length; offset += batchSize) {
    const { data, error } = await supabase.from("quality_checklist_groups")
      .select("id,title")
      .in("id", ids.slice(offset, offset + batchSize))
      .abortSignal(signal);
    if (error) throw toError(error);
    for (const row of data ?? []) titles.set(row.id, row.title);
  }
  return titles;
}

/** Только фактические ответы выбранных проверок, с обычной проверкой RLS. */
export async function listCriterionAnswers(
  reviewIds: string[],
  signal: AbortSignal,
): Promise<QualityCriterionAnswer[]> {
  const ids = [...new Set(reviewIds)];
  if (ids.length === 0) return [];
  const answers: QualityCriterionAnswer[] = [];
  const batchSize = 40;
  const pageSize = 500;
  const supabase = createClient();
  for (let start = 0; start < ids.length; start += batchSize) {
    const batch = ids.slice(start, start + batchSize);
    for (let offset = 0;;) {
      const { data, count, error } = await supabase.from("quality_review_scores")
        .select("review_id,item_id,item_title,group_id,group_title,group_sort_order,item_sort_order,source_rule,value", { count: "exact" })
        .in("review_id", batch)
        .eq("is_na", false)
        .in("value", [0, 1, 2])
        .order("review_id")
        .order("item_id")
        .range(offset, offset + pageSize - 1)
        .abortSignal(signal);
      if (error) throw toError(error);
      if (!data?.length) break;
      answers.push(...data);
      offset += data.length;
      if (count !== null && offset >= count) break;
    }
  }
  return answers;
}

/** Проверка вместе с ответами — для карточки и для повторного открытия формы. */
export async function getReview(reviewId: string): Promise<QualityReviewWithScores> {
  const supabase = createClient();
  const [reviewResult, scoresResult] = await Promise.all([
    supabase.from("quality_reviews").select("*").eq("id", reviewId).single(),
    supabase.from("quality_review_scores").select("*").eq("review_id", reviewId),
  ]);
  if (reviewResult.error) throw toError(reviewResult.error);
  if (scoresResult.error) throw toError(scoresResult.error);
  return {
    review: asReviewRow(reviewResult.data),
    scores: scoresResult.data as QualityScoreRow[],
  };
}

/** Прошлые проверки того же лида — для предупреждения «этот лид уже проверяли». */
export async function findReviewsByLead(crmLeadId: number, excludeReviewId?: string, department: QualityDepartment = "recruiter"): Promise<QualityReviewRow[]> {
  const supabase = createClient();
  let query = supabase.from("quality_reviews").select("*").eq("crm_lead_id", crmLeadId).eq("department", department);
  if (excludeReviewId) query = query.neq("id", excludeReviewId);

  const { data, error } = await query.order("review_date", { ascending: false }).limit(5);
  if (error) throw toError(error);
  return (data ?? []).map(asReviewRow);
}

/**
 * Ошибка одновременного редактирования: кто-то сохранил эту проверку,
 * пока её держали открытой. Отдельный класс, а не разбор текста ошибки в
 * компоненте — интерфейсу нужно предложить перечитать данные, а не просто
 * показать сообщение. Тот же приём, что у вакансий.
 */
export class QualityVersionConflictError extends Error {
  constructor() {
    super("Кто-то уже изменил эту проверку. Обновите данные и повторите правку.");
    this.name = "QualityVersionConflictError";
  }
}

export interface SaveReviewInput {
  reviewId?: string | null;
  /** Версия строки на момент открытия. Обязательна при правке — см. B3. */
  expectedVersion?: number | null;
  checklistId: string;
  checklistVersion?: number;
  kind: QualityKind;
  crmLeadId: number | null;
  reviewNumber?: string;
  managerDetails?: { evidence: string; strengths: string; weaknesses: string; conclusion: string };
  project: string;
  employeeName: string;
  employeeUserId?: string | null;
  reviewerName?: string | null;
  reviewDate?: string | null;
  callDate?: string | null;
  callType?: string | null;
  position?: string | null;
  city?: string | null;
  objection?: string | null;
  crmComment?: string | null;
  handlingSpeed?: string | null;
  outboundCalls?: number | null;
  isTarget?: boolean | null;
  violation?: string | null;
  recommendations?: string | null;
  isCase?: boolean;
  caseComment?: string | null;
  status?: "draft" | "completed";
  answers: QualityAnswer[];
}

export interface SaveReviewResult {
  id: string;
  version: number;
  total_score: number | null;
  group_scores: Record<string, number | null>;
  has_critical: boolean;
}

/**
 * Сохраняет проверку целиком. Итог приходит из базы — здесь он не считается
 * и не отправляется: `qualityScore.ts` нужен форме для превью, но записанное
 * значение всегда то, что посчитал `portal_save_quality_review`.
 */
export async function saveReview(input: SaveReviewInput): Promise<SaveReviewResult> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc("portal_save_quality_review", {
    p_review_id: input.reviewId ?? null,
    p_expected_version: input.expectedVersion ?? undefined,
    p_payload: {
      checklist_id: input.checklistId,
      checklist_version: input.checklistVersion ?? null,
      kind: input.kind,
      crm_lead_id: input.crmLeadId,
      review_number: input.reviewNumber ?? null,
      manager_details: input.managerDetails ?? null,
      project: input.project,
      employee_name: input.employeeName,
      employee_user_id: input.employeeUserId ?? null,
      reviewer_name: input.reviewerName ?? null,
      review_date: input.reviewDate ?? null,
      call_date: input.callDate ?? null,
      call_type: input.callType ?? null,
      position: input.position ?? null,
      city: input.city ?? null,
      objection: input.objection ?? null,
      crm_comment: input.crmComment ?? null,
      handling_speed: input.handlingSpeed ?? null,
      outbound_calls: input.outboundCalls ?? null,
      is_target: input.isTarget ?? null,
      violation: input.violation ?? null,
      recommendations: input.recommendations ?? null,
      is_case: input.isCase ?? false,
      case_comment: input.caseComment ?? null,
      status: input.status ?? "completed",
      scores: input.answers.map((answer) => ({
        item_id: answer.itemId,
        value: answer.value,
        is_na: answer.isNa,
        note: answer.note ?? null,
      })),
    },
  } as never);

  if (error) {
    if (error.message?.includes("version_conflict")) throw new QualityVersionConflictError();
    throw toError(error);
  }
  return data as unknown as SaveReviewResult;
}

/** Сводка за период. Агрегат считает база — см. комментарий у RPC. */
export async function loadReport(
  from: string,
  to: string,
  project?: string,
  kind?: QualityKind,
  department: QualityDepartment = "recruiter",
  signal?: AbortSignal,
): Promise<QualityReportRow[]> {
  const supabase = createClient();
  const query = supabase.rpc("portal_quality_report_department", {
    p_department: department,
    p_from: from,
    p_to: to,
    p_project: project ?? undefined,
    p_kind: kind ?? undefined,
  } as never);
  const { data, error } = await (signal ? query.abortSignal(signal) : query);
  if (error) throw toError(error);
  return (data ?? []) as unknown as QualityReportRow[];
}

/**
 * Разрез сводки по блокам чек-листа — «Сводная по рекрутерам» из Excel.
 *
 * Отдельный агрегат, а не разбор `group_scores` на клиенте: раскрывать
 * jsonb в браузере пришлось бы по всем строкам периода, то есть сначала
 * загрузить их все — ровно то, чего раздел избегает серверной пагинацией.
 */
export async function loadReportByGroup(
  from: string,
  to: string,
  project?: string,
  kind?: QualityKind,
  employeeName?: string,
  department: QualityDepartment = "recruiter",
  signal?: AbortSignal,
): Promise<QualityGroupReportRow[]> {
  const supabase = createClient();
  const query = supabase.rpc("portal_quality_report_by_group_department", {
    p_department: department,
    p_from: from,
    p_to: to,
    p_project: project ?? undefined,
    p_kind: kind ?? undefined,
    p_employee: employeeName ?? undefined,
  } as never);
  const { data, error } = await (signal ? query.abortSignal(signal) : query);
  if (error) throw toError(error);
  return (data ?? []) as unknown as QualityGroupReportRow[];
}

/**
 * Помесячная динамика: сколько проверок и какой средний итог по месяцам.
 *
 * Считает база, а не клиент: собрать помесячный разрез из готовых агрегатов
 * нельзя — они отдают средние за период целиком, а тянуть в браузер отдельные
 * проверки ради графика значило бы вернуть «загрузить всё», от которого раздел
 * ушёл с первого дня.
 */
export async function loadReportByMonth(
  from: string,
  to: string,
  project?: string,
  kind?: QualityKind,
  department: QualityDepartment = "recruiter",
  signal?: AbortSignal,
): Promise<QualityMonthRow[]> {
  const supabase = createClient();
  const query = supabase.rpc("portal_quality_report_by_month_department", {
    p_department: department,
    p_from: from,
    p_to: to,
    p_project: project ?? undefined,
    p_kind: kind ?? undefined,
  } as never);
  const { data, error } = await (signal ? query.abortSignal(signal) : query);
  if (error) throw toError(error);
  return (data ?? []) as unknown as QualityMonthRow[];
}

/**
 * Возражения кандидатов: как часто звучит каждое и с каким итогом
 * отрабатывается. Единственный агрегат раздела про то, что говорят
 * кандидаты, а не про то, как работают сотрудники.
 */
export async function loadObjectionStats(
  from: string,
  to: string,
  project?: string,
  kind?: QualityKind,
  department: QualityDepartment = "recruiter",
  signal?: AbortSignal,
): Promise<QualityObjectionRow[]> {
  const supabase = createClient();
  const query = supabase.rpc("portal_quality_objection_stats_department", {
    p_department: department,
    p_from: from,
    p_to: to,
    p_project: project ?? undefined,
    p_kind: kind ?? undefined,
  } as never);
  const { data, error } = await (signal ? query.abortSignal(signal) : query);
  if (error) throw toError(error);
  return (data ?? []) as unknown as QualityObjectionRow[];
}

/** Распределение завершённых проверок по диапазонам итога. */
export async function loadScoreDistribution(
  from: string,
  to: string,
  project?: string,
  kind?: QualityKind,
  department: QualityDepartment = "recruiter",
  signal?: AbortSignal,
): Promise<QualityBucketRow[]> {
  const supabase = createClient();
  const query = supabase.rpc("portal_quality_score_distribution_department", {
    p_department: department,
    p_from: from,
    p_to: to,
    p_project: project ?? undefined,
    p_kind: kind ?? undefined,
  } as never);
  const { data, error } = await (signal ? query.abortSignal(signal) : query);
  if (error) throw toError(error);
  return (data ?? []) as unknown as QualityBucketRow[];
}

/**
 * Убирает проверку из работы и из отчётности либо возвращает обратно.
 *
 * Отдельная RPC, а не UPDATE из браузера: у `quality_reviews` нет
 * UPDATE-гранта вовсе, и появляться ему нельзя — иначе тем же путём можно
 * было бы переписать `total_score` мимо расчёта (ADR-006).
 */
export async function setReviewArchived(reviewId: string, archived: boolean): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc("portal_archive_quality_review", {
    p_review_id: reviewId,
    p_archived: archived,
  } as never);
  if (error) throw toError(error);
}
