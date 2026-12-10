import { afterAll, beforeAll, describe, expect, it } from "vitest";
// Чистая половина формулы — та самая, что считает превью в форме. Тест D2
// сверяет её с расчётом базы на одних и тех же входах (долг ADR-006).
import {
  calculateReviewScore,
  type AnswerMap,
  type ScoreGroup,
} from "@/components/portal/sections/quality/qualityScore";
import {
  asUserFetch,
  cleanupTestFixtures,
  createTestPortalUser,
  insertTestRow,
  readRowAsServiceRole,
  serviceRoleFetch,
  testMarker,
  type TestPortalUser,
} from "./client";

/**
 * Права и целостность раздела «Контроль качества» (TASK-013).
 *
 * До этого набора раздел не был покрыт ни одним тестом прав: unit-тесты
 * проверяли формулу расчёта, а всё, что касается доступа, держалось на
 * чтении миграций глазами. Аудит нашёл в этом месте настоящую дыру (SEC-01),
 * поэтому тесты писались вместе с исправлением и должны падать, если оно
 * когда-нибудь откатится.
 *
 * Проверяется три слоя:
 *   1. политики RLS — кто какие строки видит;
 *   2. гранты — в `quality_reviews` нельзя писать напрямую вообще;
 *   3. тело RPC — гейт по правам, по проекту (обоим!), вид проверки из
 *      шаблона и запрет завершить незаполненную проверку.
 */
describe("RLS: контроль качества — доступ, проекты и целостность RPC", () => {
  const marker = testMarker();
  const projectA = `${marker}-A`;
  const projectB = `${marker}-B`;

  let coordinatorA: TestPortalUser;
  // Отдельный координатор для редактора: на пару «вид + проект» стоит
  // уникальный индекс, поэтому каждому сценарию нужен свой проект, а доступ
  // к ним — свой пользователь.
  const editorProjects = [1, 2, 3, 4, 5, 6].map((n) => `${marker}-E${n}`);
  let coordinatorEditor: { id: string };
  let managerA: TestPortalUser;
  let recruiterA: TestPortalUser;

  let checklistId: string;
  let gateItemId: string;
  let scoredItemId: string;
  let secondScoredItemId: string;
  let reviewInB: { id: string };

  // Отдельная учётка с уникальным ФИО: автосвязка ставится только при
  // единственном совпадении, а `createTestPortalUser` даёт всем
  // координаторам одинаковое имя «RLS Test coordinator».
  const employeeFullName = `${marker} Сотрудник Портала`;
  let employeeUser: { id: string };

  async function callSave(userId: string, body: Record<string, unknown>): Promise<Response> {
    return asUserFetch(userId, "/rpc/portal_save_quality_review", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  /** Полный набор ответов на все три пункта — «завершить» с ним разрешено. */
  function fullScores(): Array<Record<string, unknown>> {
    return [
      { item_id: gateItemId, value: 1, is_na: false },
      { item_id: scoredItemId, value: 2, is_na: false },
      { item_id: secondScoredItemId, value: 1, is_na: false },
    ];
  }

  beforeAll(async () => {
    coordinatorA = await createTestPortalUser("coordinator", [projectA], marker);
    managerA = await createTestPortalUser("manager", [projectA], marker);
    recruiterA = await createTestPortalUser("recruiter", [projectA], marker);

    // Собственный шаблон вместо засеянного общего: тест не должен зависеть
    // от содержимого seed-миграций и не должен их менять.
    const checklist = await insertTestRow<{ id: string }>("quality_checklists", {
      title: `${marker} чек-лист`,
      kind: "call",
      project: projectA,
    });
    checklistId = checklist.id;

    const group = await insertTestRow<{ id: string }>("quality_checklist_groups", {
      checklist_id: checklistId,
      title: "Блок",
      sort_order: 1,
      counts_in_total: true,
    });

    const gate = await insertTestRow<{ id: string }>("quality_checklist_items", {
      group_id: group.id,
      title: "Было возражение?",
      scale: "yes_no",
      sort_order: 1,
    });
    gateItemId = gate.id;

    const first = await insertTestRow<{ id: string }>("quality_checklist_items", {
      group_id: group.id,
      title: "Пункт с баллом",
      scale: "0-1-2",
      sort_order: 2,
    });
    scoredItemId = first.id;

    const second = await insertTestRow<{ id: string }>("quality_checklist_items", {
      group_id: group.id,
      title: "Второй пункт с баллом",
      scale: "0-1-2",
      sort_order: 3,
    });
    secondScoredItemId = second.id;

    employeeUser = await insertTestRow<{ id: string }>("portal_users", {
      full_name: employeeFullName,
      login: `${marker}emp`.toLowerCase().slice(0, 32),
      password_hash: "rls-test-fixture-not-a-real-hash",
      role: "recruiter",
      projects: [projectA],
      is_active: true,
    });

    coordinatorEditor = await insertTestRow<{ id: string }>("portal_users", {
      full_name: `${marker} Редактор шаблонов`,
      login: `${marker}edit`.toLowerCase().slice(0, 32),
      password_hash: "rls-test-fixture-not-a-real-hash",
      role: "coordinator",
      projects: [...editorProjects, projectA],
      is_active: true,
    });

    // Проверка чужого проекта — цель попыток доступа ниже.
    reviewInB = await insertTestRow<{ id: string }>("quality_reviews", {
      checklist_id: checklistId,
      checklist_version: 1,
      kind: "call",
      crm_lead_id: 555001,
      project: projectB,
      employee_name: "Сотрудник B",
      reviewer_name: "Проверяющий B",
      status: "completed",
    });
  });

  afterAll(async () => {
    await cleanupTestFixtures(marker);
  });

  // --- Чтение -----------------------------------------------------------

  it("координатор не видит проверки чужого проекта", async () => {
    const response = await asUserFetch(coordinatorA.id, `/quality_reviews?id=eq.${reviewInB.id}&select=id`);
    const rows = (await response.json()) as unknown[];
    expect(rows).toHaveLength(0);
  });

  it("рекрутёр не видит проверки вовсе — раздел ему не выдан", async () => {
    const response = await asUserFetch(recruiterA.id, "/quality_reviews?select=id&limit=5");
    const rows = (await response.json()) as unknown[];
    expect(rows).toHaveLength(0);
  });

  it("рекрутёр не видит и шаблоны проверок", async () => {
    const response = await asUserFetch(recruiterA.id, `/quality_checklists?id=eq.${checklistId}&select=id`);
    const rows = (await response.json()) as unknown[];
    expect(rows).toHaveLength(0);
  });

  // --- Прямая запись мимо RPC -------------------------------------------

  it("прямой INSERT в quality_reviews отвергается даже у координатора", async () => {
    // У таблицы нет ни INSERT-политики, ни гранта: единственный путь
    // записи — portal_save_quality_review, которая считает проценты сама.
    const response = await asUserFetch(coordinatorA.id, "/quality_reviews", {
      method: "POST",
      body: JSON.stringify({
        checklist_id: checklistId,
        checklist_version: 1,
        kind: "call",
        crm_lead_id: 555002,
        project: projectA,
        employee_name: "Попытка",
        reviewer_name: "Попытка",
        total_score: 100,
      }),
    });
    expect(response.status).toBe(403);
  });

  it("прямой UPDATE quality_reviews отвергается — итог нельзя переписать в обход расчёта", async () => {
    const response = await asUserFetch(coordinatorA.id, `/quality_reviews?id=eq.${reviewInB.id}`, {
      method: "PATCH",
      body: JSON.stringify({ total_score: 100 }),
    });
    expect(response.status).toBe(403);
  });

  // --- Права на RPC ------------------------------------------------------

  it("менеджер читает раздел, но сохранить проверку не может", async () => {
    const response = await callSave(managerA.id, {
      p_review_id: null,
      p_payload: {
        checklist_id: checklistId,
        crm_lead_id: 555003,
        project: projectA,
        employee_name: "Сотрудник A",
        scores: fullScores(),
      },
    });
    expect(response.status).toBe(403);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("42501");
  });

  it("координатор не может создать проверку в чужом проекте", async () => {
    const response = await callSave(coordinatorA.id, {
      p_review_id: null,
      p_payload: {
        checklist_id: checklistId,
        crm_lead_id: 555004,
        project: projectB,
        employee_name: "Сотрудник B",
        scores: fullScores(),
      },
    });
    expect(response.status).toBe(403);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("42501");
  });

  it("SEC-01: координатор не может обновить проверку чужого проекта, зная её id", async () => {
    // Ключевой регресс-тест фазы A: до 20260819110000 проверялся только
    // проект из payload, поэтому чужую проверку можно было переписать и
    // заодно перенести в свой проект.
    const response = await callSave(coordinatorA.id, {
      p_review_id: reviewInB.id,
      p_payload: {
        checklist_id: checklistId,
        crm_lead_id: 999999,
        project: projectA,
        employee_name: "Подмена",
        scores: fullScores(),
      },
    });
    expect(response.status).toBe(403);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("42501");

    const untouched = await readRowAsServiceRole<{ project: string; employee_name: string; crm_lead_id: number }>(
      "quality_reviews",
      reviewInB.id,
    );
    expect(untouched?.project).toBe(projectB);
    expect(untouched?.employee_name).toBe("Сотрудник B");
    expect(Number(untouched?.crm_lead_id)).toBe(555001);
  });

  // --- Целостность данных ------------------------------------------------

  it("BUG-01: завершить проверку с незаполненными пунктами нельзя", async () => {
    const response = await callSave(coordinatorA.id, {
      p_review_id: null,
      p_payload: {
        checklist_id: checklistId,
        crm_lead_id: 555005,
        project: projectA,
        employee_name: "Сотрудник A",
        status: "completed",
        // Отвечен только переключатель — два пункта с баллами пропущены.
        scores: [{ item_id: gateItemId, value: 1, is_na: false }],
      },
    });
    expect(response.ok).toBe(false);
    const body = (await response.json()) as { code: string; message: string };
    expect(body.code).toBe("P0001");
    expect(body.message).toContain("не заполнено");
  });

  it("черновик с пропусками сохранить можно — незаконченную проверку нужно уметь отложить", async () => {
    const response = await callSave(coordinatorA.id, {
      p_review_id: null,
      p_payload: {
        checklist_id: checklistId,
        crm_lead_id: 555006,
        project: projectA,
        employee_name: "Сотрудник A",
        status: "draft",
        scores: [{ item_id: gateItemId, value: 1, is_na: false }],
      },
    });
    expect(response.ok).toBe(true);
  });

  it("выключенный переключателем блок не требует заполнения", async () => {
    const response = await callSave(coordinatorA.id, {
      p_review_id: null,
      p_payload: {
        checklist_id: checklistId,
        crm_lead_id: 555007,
        project: projectA,
        employee_name: "Сотрудник A",
        status: "completed",
        // «Возражения не было» — остальные пункты блока заполнять не нужно.
        scores: [{ item_id: gateItemId, value: 0, is_na: false }],
      },
    });
    expect(response.ok).toBe(true);
    const saved = (await response.json()) as { total_score: number | null };
    // Единственный блок выключен, считать нечего — прочерк, а не ноль.
    expect(saved.total_score).toBeNull();
  });

  it("SEC-02: вид проверки берётся из шаблона, а не из payload", async () => {
    const response = await callSave(coordinatorA.id, {
      p_review_id: null,
      p_payload: {
        checklist_id: checklistId,
        kind: "refusal", // шаблон — 'call'; значение из payload обязано игнорироваться
        crm_lead_id: 555008,
        project: projectA,
        employee_name: "Сотрудник A",
        status: "completed",
        scores: fullScores(),
      },
    });
    expect(response.ok).toBe(true);
    const saved = (await response.json()) as { id: string };

    const stored = await readRowAsServiceRole<{ kind: string }>("quality_reviews", saved.id);
    expect(stored?.kind).toBe("call");
  });

  it("итог считает база: присланный клиентом total_score игнорируется", async () => {
    const response = await callSave(coordinatorA.id, {
      p_review_id: null,
      p_payload: {
        checklist_id: checklistId,
        crm_lead_id: 555009,
        project: projectA,
        employee_name: "Сотрудник A",
        status: "completed",
        total_score: 100,
        scores: fullScores(),
      },
    });
    expect(response.ok).toBe(true);
    const saved = (await response.json()) as { total_score: string | number };
    // Балл 2 и балл 1 при максимуме 2 у каждого: (2+1)/(2*2) = 75%.
    expect(Number(saved.total_score)).toBe(75);
  });

  it("пункт чужого шаблона в payload отвергается", async () => {
    const otherChecklist = await insertTestRow<{ id: string }>("quality_checklists", {
      title: `${marker} чужой`,
      kind: "call",
      project: `${projectA}-other`,
    });
    const otherGroup = await insertTestRow<{ id: string }>("quality_checklist_groups", {
      checklist_id: otherChecklist.id,
      title: "Чужой блок",
      sort_order: 1,
    });
    const otherItem = await insertTestRow<{ id: string }>("quality_checklist_items", {
      group_id: otherGroup.id,
      title: "Чужой пункт",
      scale: "0-2",
      sort_order: 1,
    });

    const response = await callSave(coordinatorA.id, {
      p_review_id: null,
      p_payload: {
        checklist_id: checklistId,
        crm_lead_id: 555010,
        project: projectA,
        employee_name: "Сотрудник A",
        status: "draft",
        scores: [{ item_id: otherItem.id, value: 2, is_na: false }],
      },
    });
    expect(response.ok).toBe(false);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("P0001");
  });

  // --- Обнуление по нарушению ----------------------------------------------

  it("нарушение обнуляет итог, но не проценты блоков", async () => {
    // Обратная связь команды КЦ 20 августа: дезинформация, хамство и слив
    // кандидата обнуляют звонок. Проценты блоков при этом остаются
    // настоящими — на них строится разрез по блокам, и обнули мы их тоже,
    // сводка за месяц просела бы от одного нарушения.
    const clean = await callSave(coordinatorA.id, {
      p_review_id: null,
      p_payload: {
        checklist_id: checklistId,
        crm_lead_id: 555060,
        project: projectA,
        employee_name: `${marker} Нарушитель`,
        status: "completed",
        scores: fullScores(),
      },
    });
    expect(clean.ok).toBe(true);
    const cleanBody = (await clean.json()) as { total_score: number; group_scores: Record<string, number | null> };
    expect(Number(cleanBody.total_score)).toBe(75);

    const violated = await callSave(coordinatorA.id, {
      p_review_id: null,
      p_payload: {
        checklist_id: checklistId,
        crm_lead_id: 555061,
        project: projectA,
        employee_name: `${marker} Нарушитель`,
        status: "completed",
        violation: "Хамство",
        scores: fullScores(),
      },
    });
    expect(violated.ok).toBe(true);
    const body = (await violated.json()) as {
      total_score: number;
      group_scores: Record<string, number | null>;
      has_critical: boolean;
    };

    expect(Number(body.total_score)).toBe(0);
    // Те же ответы без нарушения дали 75 — блоки должны совпасть до знака.
    expect(body.group_scores).toEqual(cleanBody.group_scores);
    // Нарушение — не критический пункт: причины обнуления разные, и
    // смешать их значило бы показать баннер «критическая ошибка» там, где
    // её не было.
    expect(body.has_critical).toBe(false);
  });

  it("снятое нарушение возвращает настоящий итог", async () => {
    // Проверяющий может ошибиться и проставить нарушение не тому звонку.
    // Обнуление не должно оставаться навсегда.
    const created = await callSave(coordinatorA.id, {
      p_review_id: null,
      p_payload: {
        checklist_id: checklistId,
        crm_lead_id: 555062,
        project: projectA,
        employee_name: `${marker} Ошибочный`,
        status: "completed",
        violation: "Дезинформация",
        scores: fullScores(),
      },
    });
    expect(created.ok).toBe(true);
    const createdBody = (await created.json()) as { id: string; total_score: number; version: number };
    expect(Number(createdBody.total_score)).toBe(0);

    const fixed = await callSave(coordinatorA.id, {
      p_review_id: createdBody.id,
      p_expected_version: createdBody.version,
      p_payload: {
        checklist_id: checklistId,
        crm_lead_id: 555062,
        project: projectA,
        employee_name: `${marker} Ошибочный`,
        status: "completed",
        violation: "",
        scores: fullScores(),
      },
    });
    expect(fixed.ok).toBe(true);
    expect(Number(((await fixed.json()) as { total_score: number }).total_score)).toBe(75);
  });

  // --- Сводка -------------------------------------------------------------

  it("C1: сводка отдаёт scored_count отдельно от reviews_count", async () => {
    // Две завершённые проверки одного сотрудника: одна с баллами, вторая
    // целиком «не применимо» — у неё итога нет вовсе (считать не из чего).
    // Именно на таком сочетании средний и уезжал, пока взвешивали на
    // reviews_count.
    const employee = `${marker} Отчётный`;

    const scored = await callSave(coordinatorA.id, {
      p_review_id: null,
      p_payload: {
        checklist_id: checklistId,
        crm_lead_id: 555020,
        project: projectA,
        employee_name: employee,
        status: "completed",
        scores: fullScores(),
      },
    });
    expect(scored.ok).toBe(true);
    expect(Number(((await scored.json()) as { total_score: number }).total_score)).toBe(75);

    const unscored = await callSave(coordinatorA.id, {
      p_review_id: null,
      p_payload: {
        checklist_id: checklistId,
        crm_lead_id: 555021,
        project: projectA,
        employee_name: employee,
        status: "completed",
        scores: [
          { item_id: gateItemId, value: 1, is_na: false },
          { item_id: scoredItemId, value: null, is_na: true },
          { item_id: secondScoredItemId, value: null, is_na: true },
        ],
      },
    });
    expect(unscored.ok).toBe(true);
    expect(((await unscored.json()) as { total_score: number | null }).total_score).toBeNull();

    const report = await asUserFetch(coordinatorA.id, "/rpc/portal_quality_report", {
      method: "POST",
      body: JSON.stringify({ p_from: "2020-01-01", p_to: "2100-01-01", p_project: projectA }),
    });
    expect(report.ok).toBe(true);

    const rows = (await report.json()) as {
      employee_name: string;
      reviews_count: number;
      scored_count: number;
      avg_total: number | null;
    }[];
    const mine = rows.find((r) => r.employee_name === employee);

    expect(mine).toBeDefined();
    expect(Number(mine?.reviews_count)).toBe(2);
    expect(Number(mine?.scored_count)).toBe(1);
    expect(Number(mine?.avg_total)).toBe(75);
  });

  it("черновики в сводку не попадают", async () => {
    const employee = `${marker} Черновиковый`;

    const draft = await callSave(coordinatorA.id, {
      p_review_id: null,
      p_payload: {
        checklist_id: checklistId,
        crm_lead_id: 555022,
        project: projectA,
        employee_name: employee,
        status: "draft",
        scores: fullScores(),
      },
    });
    expect(draft.ok).toBe(true);

    const report = await asUserFetch(coordinatorA.id, "/rpc/portal_quality_report", {
      method: "POST",
      body: JSON.stringify({ p_from: "2020-01-01", p_to: "2100-01-01", p_project: projectA }),
    });
    const rows = (await report.json()) as { employee_name: string }[];
    expect(rows.some((r) => r.employee_name === employee)).toBe(false);
  });

  it("G1: разрез по блокам даёт средний процент на блок", async () => {
    // Тот самый отчёт, который в Excel назывался «Сводная по рекрутерам».
    const employee = `${marker} Блочный`;

    // Первая: 2 и 1 из двух пунктов по 2 → (2+1)/4 = 75%.
    await callSave(coordinatorA.id, {
      p_review_id: null,
      p_payload: {
        checklist_id: checklistId,
        crm_lead_id: 555040,
        project: projectA,
        employee_name: employee,
        status: "completed",
        scores: fullScores(),
      },
    });

    // Вторая: 0 и 1 → (0+1)/4 = 25%. Средний по блоку должен стать 50%.
    await callSave(coordinatorA.id, {
      p_review_id: null,
      p_payload: {
        checklist_id: checklistId,
        crm_lead_id: 555041,
        project: projectA,
        employee_name: employee,
        status: "completed",
        scores: [
          { item_id: gateItemId, value: 1, is_na: false },
          { item_id: scoredItemId, value: 0, is_na: false },
          { item_id: secondScoredItemId, value: 1, is_na: false },
        ],
      },
    });

    const response = await asUserFetch(coordinatorA.id, "/rpc/portal_quality_report_by_group", {
      method: "POST",
      body: JSON.stringify({
        p_from: "2020-01-01",
        p_to: "2100-01-01",
        p_project: projectA,
        p_employee: employee,
      }),
    });
    expect(response.ok).toBe(true);

    const rows = (await response.json()) as {
      group_title: string;
      reviews_count: number;
      scored_count: number;
      avg_percent: number | null;
    }[];

    expect(rows).toHaveLength(1);
    expect(rows[0].group_title).toBe("Блок");
    expect(Number(rows[0].reviews_count)).toBe(2);
    expect(Number(rows[0].scored_count)).toBe(2);
    expect(Number(rows[0].avg_percent)).toBe(50);
  });

  it("G1: блок без числа остаётся в выдаче с пустым процентом", async () => {
    // Все пункты «не применимо» — считать нечего, но блок из отчёта
    // исчезать не должен: «оценок нет» и «блока нет» — разные вещи.
    const employee = `${marker} Пустоблочный`;

    await callSave(coordinatorA.id, {
      p_review_id: null,
      p_payload: {
        checklist_id: checklistId,
        crm_lead_id: 555042,
        project: projectA,
        employee_name: employee,
        status: "completed",
        scores: [
          { item_id: gateItemId, value: 1, is_na: false },
          { item_id: scoredItemId, value: null, is_na: true },
          { item_id: secondScoredItemId, value: null, is_na: true },
        ],
      },
    });

    const response = await asUserFetch(coordinatorA.id, "/rpc/portal_quality_report_by_group", {
      method: "POST",
      body: JSON.stringify({
        p_from: "2020-01-01",
        p_to: "2100-01-01",
        p_project: projectA,
        p_employee: employee,
      }),
    });
    const rows = (await response.json()) as {
      reviews_count: number;
      scored_count: number;
      avg_percent: number | null;
    }[];

    expect(rows).toHaveLength(1);
    expect(Number(rows[0].reviews_count)).toBe(1);
    expect(Number(rows[0].scored_count)).toBe(0);
    expect(rows[0].avg_percent).toBeNull();
  });

  it("G1: рекрутёр не получает из разреза по блокам ничего", async () => {
    const response = await asUserFetch(recruiterA.id, "/rpc/portal_quality_report_by_group", {
      method: "POST",
      body: JSON.stringify({ p_from: "2020-01-01", p_to: "2100-01-01" }),
    });
    expect(response.ok).toBe(true);
    expect((await response.json()) as unknown[]).toHaveLength(0);
  });

  it("менеджер видит сводку — раздел ему открыт на чтение", async () => {
    const report = await asUserFetch(managerA.id, "/rpc/portal_quality_report", {
      method: "POST",
      body: JSON.stringify({ p_from: "2020-01-01", p_to: "2100-01-01", p_project: projectA }),
    });
    expect(report.ok).toBe(true);
  });

  it("рекрутёр не получает из сводки ничего — раздела у него нет", async () => {
    const report = await asUserFetch(recruiterA.id, "/rpc/portal_quality_report", {
      method: "POST",
      body: JSON.stringify({ p_from: "2020-01-01", p_to: "2100-01-01" }),
    });
    // Функция SECURITY DEFINER и проверяет право внутри запроса: отказа не
    // будет, но и строк тоже.
    expect(report.ok).toBe(true);
    expect((await report.json()) as unknown[]).toHaveLength(0);
  });

  // --- Журнал действий (C5) ----------------------------------------------

  it("C5: создание и правка проверки пишутся в журнал с «было → стало»", async () => {
    const employee = `${marker} Журнальный`;

    const created = await callSave(coordinatorA.id, {
      p_review_id: null,
      p_payload: {
        checklist_id: checklistId,
        crm_lead_id: 555030,
        project: projectA,
        employee_name: employee,
        status: "draft",
        scores: [
          { item_id: gateItemId, value: 1, is_na: false },
          { item_id: scoredItemId, value: 0, is_na: false },
          { item_id: secondScoredItemId, value: 0, is_na: false },
        ],
      },
    });
    expect(created.ok).toBe(true);
    const review = (await created.json()) as { id: string; version: number };

    // Правка: балл поднят с 0 до 2, черновик завершён. Версия обязательна
    // с B3 — без неё база отвергнет обновление.
    const updated = await callSave(coordinatorA.id, {
      p_review_id: review.id,
      p_expected_version: review.version,
      p_payload: {
        checklist_id: checklistId,
        crm_lead_id: 555030,
        project: projectA,
        employee_name: employee,
        status: "completed",
        scores: [
          { item_id: gateItemId, value: 1, is_na: false },
          { item_id: scoredItemId, value: 2, is_na: false },
          { item_id: secondScoredItemId, value: 0, is_na: false },
        ],
      },
    });
    expect(updated.ok).toBe(true);

    // Журнал читает только head — заводим его специально для этой проверки.
    const head = await createTestPortalUser("head", [projectA], `${marker}h`);
    const log = await asUserFetch(head.id, "/rpc/portal_admin_list_audit", {
      method: "POST",
      body: JSON.stringify({ p_limit: 200 }),
    });
    expect(log.ok).toBe(true);

    const entries = (await log.json()) as {
      action: string;
      details: {
        review_id?: string;
        employee_name?: string;
        status?: { from: string; to: string };
        total_score?: { from: number | null; to: number | null };
        scores?: { item: string; from: string; to: string }[];
      };
    }[];

    const createdEntry = entries.find(
      (e) => e.action === "quality_review_created" && e.details.review_id === review.id,
    );
    expect(createdEntry, "запись о создании").toBeDefined();
    expect(createdEntry?.details.employee_name).toBe(employee);

    const updatedEntry = entries.find(
      (e) => e.action === "quality_review_updated" && e.details.review_id === review.id,
    );
    expect(updatedEntry, "запись о правке").toBeDefined();
    expect(updatedEntry?.details.status).toEqual({ from: "draft", to: "completed" });

    // Изменился ровно один пункт — он и должен быть в журнале, с прежним и
    // новым значением. Неизменившиеся пункты в запись не попадают.
    expect(updatedEntry?.details.scores).toEqual([
      { item: "Пункт с баллом", from: "0", to: "2" },
    ]);
  });

  it("C5: «не применимо» и снятый ответ читаются в журнале, а не кодируются", async () => {
    const employee = `${marker} Журнальный2`;

    const created = await callSave(coordinatorA.id, {
      p_review_id: null,
      p_payload: {
        checklist_id: checklistId,
        crm_lead_id: 555031,
        project: projectA,
        employee_name: employee,
        status: "draft",
        scores: [
          { item_id: gateItemId, value: 1, is_na: false },
          { item_id: scoredItemId, value: 2, is_na: false },
        ],
      },
    });
    const review = (await created.json()) as { id: string; version: number };

    // Балл заменён на «не применимо», ответ по второму пункту снят вовсе —
    // интерфейс просто не присылает его в наборе.
    await callSave(coordinatorA.id, {
      p_review_id: review.id,
      p_expected_version: review.version,
      p_payload: {
        checklist_id: checklistId,
        crm_lead_id: 555031,
        project: projectA,
        employee_name: employee,
        status: "draft",
        scores: [{ item_id: scoredItemId, value: null, is_na: true }],
      },
    });

    const head = await createTestPortalUser("head", [projectA], `${marker}h2`);
    const log = await asUserFetch(head.id, "/rpc/portal_admin_list_audit", {
      method: "POST",
      body: JSON.stringify({ p_limit: 200 }),
    });
    const entries = (await log.json()) as {
      action: string;
      details: { review_id?: string; scores?: { item: string; from: string; to: string }[] };
    }[];

    const entry = entries.find(
      (e) => e.action === "quality_review_updated" && e.details.review_id === review.id,
    );
    expect(entry).toBeDefined();

    const changes = entry?.details.scores ?? [];
    expect(changes).toContainEqual({ item: "Пункт с баллом", from: "2", to: "н/д" });
    expect(changes).toContainEqual({ item: "Было возражение?", from: "1", to: "—" });
  });

  // --- Архивация (B1) ------------------------------------------------------

  async function callArchive(userId: string, reviewId: string, archived: boolean): Promise<Response> {
    return asUserFetch(userId, "/rpc/portal_archive_quality_review", {
      method: "POST",
      body: JSON.stringify({ p_review_id: reviewId, p_archived: archived }),
    });
  }

  it("B1: архивная проверка выпадает из реестра и из сводки", async () => {
    // Главное в архивации — не колонка, а исключение из отчётности:
    // ошибочная проверка не должна двигать средние.
    const employee = `${marker} Архивный`;

    const created = await callSave(coordinatorA.id, {
      p_review_id: null,
      p_payload: {
        checklist_id: checklistId,
        crm_lead_id: 555070,
        project: projectA,
        employee_name: employee,
        status: "completed",
        scores: fullScores(),
      },
    });
    const review = (await created.json()) as { id: string };

    const inReportBefore = async () => {
      const response = await asUserFetch(coordinatorA.id, "/rpc/portal_quality_report", {
        method: "POST",
        body: JSON.stringify({ p_from: "2020-01-01", p_to: "2100-01-01", p_project: projectA }),
      });
      const rows = (await response.json()) as { employee_name: string }[];
      return rows.some((r) => r.employee_name === employee);
    };

    expect(await inReportBefore()).toBe(true);

    const archived = await callArchive(coordinatorA.id, review.id, true);
    expect(archived.ok).toBe(true);

    // Из сводки исчезла.
    expect(await inReportBefore()).toBe(false);

    // Из разреза по блокам тоже.
    const byGroup = await asUserFetch(coordinatorA.id, "/rpc/portal_quality_report_by_group", {
      method: "POST",
      body: JSON.stringify({ p_from: "2020-01-01", p_to: "2100-01-01", p_employee: employee }),
    });
    expect((await byGroup.json()) as unknown[]).toHaveLength(0);

    // Но сама строка на месте и читается — это архив, а не удаление.
    const stored = await readRowAsServiceRole<{ archived_at: string | null }>("quality_reviews", review.id);
    expect(stored?.archived_at).not.toBeNull();

    // И возвращается обратно.
    const restored = await callArchive(coordinatorA.id, review.id, false);
    expect(restored.ok).toBe(true);
    expect(await inReportBefore()).toBe(true);
  });

  it("B1: менеджер не может архивировать — раздел у него только на чтение", async () => {
    const created = await callSave(coordinatorA.id, {
      p_review_id: null,
      p_payload: {
        checklist_id: checklistId,
        crm_lead_id: 555071,
        project: projectA,
        employee_name: `${marker} Чужой архив`,
        status: "draft",
        scores: [{ item_id: scoredItemId, value: 2, is_na: false }],
      },
    });
    const review = (await created.json()) as { id: string };

    const response = await callArchive(managerA.id, review.id, true);
    expect(response.status).toBe(403);
    expect(((await response.json()) as { code: string }).code).toBe("42501");
  });

  it("B1: архивировать проверку чужого проекта нельзя даже по известному id", async () => {
    const response = await callArchive(coordinatorA.id, reviewInB.id, true);
    expect(response.status).toBe(403);
    expect(((await response.json()) as { code: string }).code).toBe("42501");

    const untouched = await readRowAsServiceRole<{ archived_at: string | null }>("quality_reviews", reviewInB.id);
    expect(untouched?.archived_at).toBeNull();
  });

  // --- Одновременное редактирование (B3) ----------------------------------

  it("B3: второе сохранение с той же версией отвергается, а не затирает первое", async () => {
    const employee = `${marker} Версионный`;

    const created = await callSave(coordinatorA.id, {
      p_review_id: null,
      p_payload: {
        checklist_id: checklistId,
        crm_lead_id: 555060,
        project: projectA,
        employee_name: employee,
        status: "draft",
        scores: [{ item_id: scoredItemId, value: 0, is_na: false }],
      },
    });
    expect(created.ok).toBe(true);
    const review = (await created.json()) as { id: string; version: number };
    // Созданная проверка — первой версии: инкремент живёт в ветке
    // обновления, пересчёт итога версию не двигает.
    expect(review.version).toBe(1);

    // Оба «проверяющих» открыли проверку и держат одну и ту же версию.
    const openedVersion = review.version;

    const first = await asUserFetch(coordinatorA.id, "/rpc/portal_save_quality_review", {
      method: "POST",
      body: JSON.stringify({
        p_review_id: review.id,
        p_expected_version: openedVersion,
        p_payload: {
          checklist_id: checklistId,
          crm_lead_id: 555060,
          project: projectA,
          employee_name: employee,
          status: "draft",
          scores: [{ item_id: scoredItemId, value: 2, is_na: false }],
        },
      }),
    });
    expect(first.ok).toBe(true);

    const second = await asUserFetch(coordinatorA.id, "/rpc/portal_save_quality_review", {
      method: "POST",
      body: JSON.stringify({
        p_review_id: review.id,
        p_expected_version: openedVersion,
        p_payload: {
          checklist_id: checklistId,
          crm_lead_id: 555060,
          project: projectA,
          employee_name: employee,
          status: "draft",
          scores: [{ item_id: scoredItemId, value: 1, is_na: false }],
        },
      }),
    });
    expect(second.ok).toBe(false);
    const body = (await second.json()) as { message: string };
    expect(body.message).toContain("version_conflict");

    // Правка первого на месте: балл 2, а не 1 от отклонённого сохранения.
    const stored = await readRowAsServiceRole<{ version: number }>("quality_reviews", review.id);
    expect(stored?.version).toBe(openedVersion + 1);

    const scores = await asUserFetch(
      coordinatorA.id,
      `/quality_review_scores?review_id=eq.${review.id}&item_id=eq.${scoredItemId}&select=value`,
    );
    expect(((await scores.json()) as { value: number }[])[0].value).toBe(2);
  });

  it("B3: обновление без версии отвергается — молча перезаписывать нельзя", async () => {
    const created = await callSave(coordinatorA.id, {
      p_review_id: null,
      p_payload: {
        checklist_id: checklistId,
        crm_lead_id: 555061,
        project: projectA,
        employee_name: `${marker} Безверсионный`,
        status: "draft",
        scores: [{ item_id: scoredItemId, value: 2, is_na: false }],
      },
    });
    const review = (await created.json()) as { id: string };

    // Ровно тот вызов, каким сохраняли до B3 — без p_expected_version.
    const response = await callSave(coordinatorA.id, {
      p_review_id: review.id,
      p_payload: {
        checklist_id: checklistId,
        crm_lead_id: 555061,
        project: projectA,
        employee_name: `${marker} Безверсионный`,
        status: "draft",
        scores: [{ item_id: scoredItemId, value: 0, is_na: false }],
      },
    });
    expect(response.ok).toBe(false);
    const body = (await response.json()) as { code: string; message: string };
    expect(body.code).toBe("P0001");
    expect(body.message).toContain("версия");
  });

  // --- Снимок формулировок (B2) -------------------------------------------

  it("B2: переименование пункта не меняет уже сохранённую проверку", async () => {
    const employee = `${marker} Снимочный`;

    // Отдельный пункт для этого теста: переименовывать общий нельзя, на нём
    // держатся ожидания соседних сценариев.
    const group = await insertTestRow<{ id: string }>("quality_checklist_groups", {
      checklist_id: checklistId,
      title: "Блок для снимка",
      sort_order: 2,
      counts_in_total: true,
    });
    const item = await insertTestRow<{ id: string }>("quality_checklist_items", {
      group_id: group.id,
      title: "Формулировка до правки",
      scale: "0-2",
      sort_order: 1,
    });

    const saved = await callSave(coordinatorA.id, {
      p_review_id: null,
      p_payload: {
        checklist_id: checklistId,
        crm_lead_id: 555050,
        project: projectA,
        employee_name: employee,
        status: "draft",
        scores: [{ item_id: item.id, value: 2, is_na: false }],
      },
    });
    expect(saved.ok).toBe(true);
    const review = (await saved.json()) as { id: string };

    // Бизнес поправил формулировку в шаблоне — и заодно заархивировал пункт.
    await serviceRoleFetch(`/quality_checklist_items?id=eq.${item.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        title: "Формулировка после правки",
        archived_at: new Date().toISOString(),
      }),
    });

    const scores = await asUserFetch(
      coordinatorA.id,
      `/quality_review_scores?review_id=eq.${review.id}&item_id=eq.${item.id}&select=item_title,group_title`,
    );
    const rows = (await scores.json()) as { item_title: string; group_title: string }[];

    expect(rows).toHaveLength(1);
    expect(rows[0].item_title).toBe("Формулировка до правки");
    expect(rows[0].group_title).toBe("Блок для снимка");
  });

  // --- Паритет двух реализаций формулы (D2) --------------------------------

  it("D2: SQL и TypeScript считают итог одинаково на всех граничных случаях", async () => {
    // Долг ADR-006. Формула живёт в двух местах: база считает то, что
    // сохраняется, интерфейс — то, что видно во время заполнения. До этого
    // теста их согласие держалось на внимательности при правках.
    //
    // Шаблон специально сложнее рабочего: два блока, один вне итога, разные
    // шкалы, вес, переключатель и критический пункт — то есть все ветки
    // расчёта разом.
    const parityChecklist = await insertTestRow<{ id: string }>("quality_checklists", {
      title: `${marker} паритет`,
      kind: "call",
      project: `${projectA}-parity`,
    });

    const groupMain = await insertTestRow<{ id: string }>("quality_checklist_groups", {
      checklist_id: parityChecklist.id,
      title: "Основной",
      sort_order: 1,
      counts_in_total: true,
    });
    const groupAside = await insertTestRow<{ id: string }>("quality_checklist_groups", {
      checklist_id: parityChecklist.id,
      title: "Возражения",
      sort_order: 2,
      counts_in_total: false,
    });

    const heavy = await insertTestRow<{ id: string }>("quality_checklist_items", {
      group_id: groupMain.id,
      title: "Пункт с весом 3",
      scale: "0-1-2",
      weight: 3,
      sort_order: 1,
    });
    const light = await insertTestRow<{ id: string }>("quality_checklist_items", {
      group_id: groupMain.id,
      title: "Обычный пункт",
      scale: "0-2",
      sort_order: 2,
    });
    const critical = await insertTestRow<{ id: string }>("quality_checklist_items", {
      group_id: groupMain.id,
      title: "Критический пункт",
      scale: "0-2",
      is_critical: true,
      sort_order: 3,
    });
    const gate = await insertTestRow<{ id: string }>("quality_checklist_items", {
      group_id: groupAside.id,
      title: "Было возражение?",
      scale: "yes_no",
      sort_order: 1,
    });
    const asideItem = await insertTestRow<{ id: string }>("quality_checklist_items", {
      group_id: groupAside.id,
      title: "Аргументация",
      scale: "0-1-2",
      sort_order: 2,
    });

    // Тот же шаблон в терминах чистой функции.
    const scoreGroups: ScoreGroup[] = [
      {
        id: groupMain.id,
        countsInTotal: true,
        items: [
          { id: heavy.id, scale: "0-1-2", weight: 3, isCritical: false },
          { id: light.id, scale: "0-2", weight: 1, isCritical: false },
          { id: critical.id, scale: "0-2", weight: 1, isCritical: true },
        ],
      },
      {
        id: groupAside.id,
        countsInTotal: false,
        items: [
          { id: gate.id, scale: "yes_no", weight: 1, isCritical: false },
          { id: asideItem.id, scale: "0-1-2", weight: 1, isCritical: false },
        ],
      },
    ];

    type Answer = { item_id: string; value: number | null; is_na: boolean };

    const cases: { name: string; scores: Answer[] }[] = [
      {
        name: "всё заполнено",
        scores: [
          { item_id: heavy.id, value: 2, is_na: false },
          { item_id: light.id, value: 0, is_na: false },
          { item_id: critical.id, value: 2, is_na: false },
          { item_id: gate.id, value: 1, is_na: false },
          { item_id: asideItem.id, value: 1, is_na: false },
        ],
      },
      {
        name: "«не применимо» уходит из знаменателя",
        scores: [
          { item_id: heavy.id, value: 2, is_na: false },
          { item_id: light.id, value: null, is_na: true },
          { item_id: critical.id, value: 2, is_na: false },
          { item_id: gate.id, value: 1, is_na: false },
          { item_id: asideItem.id, value: 2, is_na: false },
        ],
      },
      {
        name: "переключатель выключает блок",
        scores: [
          { item_id: heavy.id, value: 1, is_na: false },
          { item_id: light.id, value: 2, is_na: false },
          { item_id: critical.id, value: 2, is_na: false },
          { item_id: gate.id, value: 0, is_na: false },
        ],
      },
      {
        name: "критическая ошибка обнуляет итог",
        scores: [
          { item_id: heavy.id, value: 2, is_na: false },
          { item_id: light.id, value: 2, is_na: false },
          { item_id: critical.id, value: 0, is_na: false },
          { item_id: gate.id, value: 1, is_na: false },
          { item_id: asideItem.id, value: 2, is_na: false },
        ],
      },
      {
        name: "считать нечего — итог пустой",
        scores: [
          { item_id: heavy.id, value: null, is_na: true },
          { item_id: light.id, value: null, is_na: true },
          { item_id: critical.id, value: null, is_na: true },
          { item_id: gate.id, value: 0, is_na: false },
        ],
      },
    ];

    for (const [index, testCase] of cases.entries()) {
      const response = await callSave(coordinatorA.id, {
        p_review_id: null,
        p_payload: {
          checklist_id: parityChecklist.id,
          crm_lead_id: 555100 + index,
          project: projectA,
          employee_name: `${marker} Паритет`,
          status: "draft",
          scores: testCase.scores,
        },
      });
      expect(response.ok, testCase.name).toBe(true);

      const saved = (await response.json()) as {
        total_score: number | null;
        group_scores: Record<string, number | null>;
      };

      const answers: AnswerMap = {};
      for (const score of testCase.scores) {
        answers[score.item_id] = { value: score.value, isNa: score.is_na };
      }
      const expected = calculateReviewScore(scoreGroups, answers);

      const fromDb = saved.total_score === null ? null : Number(saved.total_score);
      expect(fromDb, `итог: ${testCase.name}`).toBe(expected.total);

      for (const group of scoreGroups) {
        const dbPercent = saved.group_scores[group.id];
        expect(
          dbPercent === null || dbPercent === undefined ? null : Number(dbPercent),
          `блок ${group.id}: ${testCase.name}`,
        ).toBe(expected.groupScores[group.id]);
      }
    }
  });

  // --- Шаблоны -----------------------------------------------------------

  it("менеджер не может править шаблон проверки", async () => {
    const response = await asUserFetch(managerA.id, `/quality_checklist_items?id=eq.${scoredItemId}`, {
      method: "PATCH",
      body: JSON.stringify({ title: "Переписано менеджером" }),
    });

    // Грант UPDATE у роли есть, поэтому отказа по привилегиям не будет:
    // политика с can_edit('quality') просто не пропускает ни одной строки,
    // и PostgREST отвечает 200 с пустым списком. Тот же приём, что в
    // viewEditPolicies.rls-test.ts — проверяем не код ответа, а то, что
    // строка не изменилась.
    expect(response.status).toBe(200);
    expect((await response.json()) as unknown[]).toHaveLength(0);

    const untouched = await readRowAsServiceRole<{ title: string }>("quality_checklist_items", scoredItemId);
    expect(untouched?.title).toBe("Пункт с баллом");
  });

  // --- Личность сотрудника (B4) ------------------------------------------

  it("B4: имя сотрудника нормализуется — края обрезаются, пробелы внутри схлопываются", async () => {
    // Ровно тот случай, который расщеплял статистику: «Иванов  Иван» и
    // «Иванов Иван» попадали в отчёт как два разных человека.
    const response = await callSave(coordinatorA.id, {
      p_review_id: null,
      p_payload: {
        checklist_id: checklistId,
        crm_lead_id: 555012,
        project: projectA,
        employee_name: "  Иванов   Иван  ",
        status: "draft",
        scores: [{ item_id: gateItemId, value: 1, is_na: false }],
      },
    });
    expect(response.ok).toBe(true);
    const saved = (await response.json()) as { id: string; employee_name: string };
    expect(saved.employee_name).toBe("Иванов Иван");

    const stored = await readRowAsServiceRole<{ employee_name: string }>("quality_reviews", saved.id);
    expect(stored?.employee_name).toBe("Иванов Иван");
  });

  it("B4: employee_user_id проставляется сам при совпадении ФИО с активной учёткой", async () => {
    const response = await callSave(coordinatorA.id, {
      p_review_id: null,
      p_payload: {
        checklist_id: checklistId,
        crm_lead_id: 555013,
        project: projectA,
        // ФИО ровно как у заведённой ниже учётной записи, но с лишними
        // пробелами — связка обязана сработать после нормализации.
        employee_name: `  ${employeeFullName}  `,
        status: "draft",
        scores: [{ item_id: gateItemId, value: 1, is_na: false }],
      },
    });
    expect(response.ok).toBe(true);
    const saved = (await response.json()) as { id: string; employee_user_id: string | null };
    expect(saved.employee_user_id).toBe(employeeUser.id);
  });

  it("B4: сотрудник без учётной записи сохраняется без связки, а не с ошибкой", async () => {
    // Учётки нет у большинства сотрудников КЦ — это норма, а не сбой.
    const response = await callSave(coordinatorA.id, {
      p_review_id: null,
      p_payload: {
        checklist_id: checklistId,
        crm_lead_id: 555014,
        project: projectA,
        employee_name: `${marker} Без учётки`,
        status: "draft",
        scores: [{ item_id: gateItemId, value: 1, is_na: false }],
      },
    });
    expect(response.ok).toBe(true);
    const saved = (await response.json()) as { employee_user_id: string | null };
    expect(saved.employee_user_id).toBeNull();
  });

  it("B4: пустое имя сотрудника отвергается", async () => {
    const response = await callSave(coordinatorA.id, {
      p_review_id: null,
      p_payload: {
        checklist_id: checklistId,
        crm_lead_id: 555015,
        project: projectA,
        employee_name: "   ",
        status: "draft",
        scores: [],
      },
    });
    expect(response.ok).toBe(false);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("P0001");
  });

  it("SEC-03: слишком длинное значение отвергается ограничением базы", async () => {
    const response = await callSave(coordinatorA.id, {
      p_review_id: null,
      p_payload: {
        checklist_id: checklistId,
        crm_lead_id: 555011,
        project: projectA,
        employee_name: "x".repeat(201),
        status: "draft",
        scores: [],
      },
    });
    expect(response.ok).toBe(false);
  });

  // --- Редактор шаблонов (фаза 4) ------------------------------------------

  async function callSaveTree(userId: string, body: Record<string, unknown>): Promise<Response> {
    return asUserFetch(userId, "/rpc/portal_save_quality_checklist_tree", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  function treePayload(title: string, project: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      title,
      kind: "call",
      project,
      groups: [
        {
          id: null,
          title: "Блок",
          counts_in_total: true,
          sort_order: 1,
          items: [
            { id: null, title: "Пункт", scale: "0-1-2", weight: 1, allow_na: true, is_critical: false, sort_order: 1 },
          ],
        },
      ],
      ...extra,
    };
  }

  it("шаблон создаётся и сразу возвращает версию", async () => {
    const response = await callSaveTree(coordinatorEditor.id, {
      p_checklist_id: null,
      p_payload: treePayload(`${marker} Новый шаблон`, editorProjects[0]),
    });

    expect(response.ok, await response.clone().text()).toBe(true);
    const body = (await response.json()) as { id: string; version: number };
    expect(body.id).toBeTruthy();
    expect(Number(body.version)).toBeGreaterThanOrEqual(1);
  });

  it("менеджер шаблон не создаёт и не правит", async () => {
    const response = await callSaveTree(managerA.id, {
      p_checklist_id: null,
      p_payload: treePayload(`${marker} Менеджерский`, editorProjects[0]),
    });

    expect(response.ok).toBe(false);
  });

  it("правка без версии и с чужой версией отвергается", async () => {
    const created = await callSaveTree(coordinatorEditor.id, {
      p_checklist_id: null,
      p_payload: treePayload(`${marker} Версионный`, editorProjects[1]),
    });
    const { id, version } = (await created.json()) as { id: string; version: number };

    const noVersion = await callSaveTree(coordinatorEditor.id, {
      p_checklist_id: id,
      p_payload: treePayload(`${marker} Версионный (правка)`, editorProjects[1]),
    });
    expect(noVersion.ok).toBe(false);

    const staleVersion = await callSaveTree(coordinatorEditor.id, {
      p_checklist_id: id,
      p_expected_version: Number(version) + 5,
      p_payload: treePayload(`${marker} Версионный (правка)`, editorProjects[1]),
    });
    expect(staleVersion.ok).toBe(false);

    const good = await callSaveTree(coordinatorEditor.id, {
      p_checklist_id: id,
      p_expected_version: version,
      p_payload: treePayload(`${marker} Версионный (правка)`, editorProjects[1]),
    });
    expect(good.ok, await good.clone().text()).toBe(true);
  });

  it("шаблон чужого проекта не правится по известному id", async () => {
    // Тот же класс дыры, что SEC-01 у проверок: проверять только проект из
    // payload недостаточно — чужой шаблон можно было бы «перенести» к себе.
    const foreign = await insertTestRow<{ id: string; version: number }>("quality_checklists", {
      title: `${marker} Чужой шаблон`,
      kind: "call",
      project: projectB,
    });

    const response = await callSaveTree(coordinatorEditor.id, {
      p_checklist_id: foreign.id,
      p_expected_version: foreign.version,
      p_payload: treePayload(`${marker} Присвоенный`, editorProjects[0]),
    });

    expect(response.ok).toBe(false);
    const untouched = await readRowAsServiceRole<{ title: string }>("quality_checklists", foreign.id);
    expect(untouched?.title).toBe(`${marker} Чужой шаблон`);
  });

  /** Дерево шаблона глазами service_role: блоки и пункты с признаком архива. */
  async function readTree(id: string) {
    const groupsResponse = await serviceRoleFetch(
      `/quality_checklist_groups?select=id,title,archived_at&checklist_id=eq.${id}&order=sort_order`,
    );
    const groups = (await groupsResponse.json()) as { id: string; title: string; archived_at: string | null }[];

    const itemsResponse = await serviceRoleFetch(
      `/quality_checklist_items?select=id,title,archived_at,group_id&group_id=in.(${groups.map((g) => g.id).join(",")})&order=sort_order`,
    );
    const items = (await itemsResponse.json()) as {
      id: string;
      title: string;
      archived_at: string | null;
      group_id: string;
    }[];

    return { groups, items };
  }

  /**
   * Версию нужно читать, а не считать в уме: триггер поднимает её на каждую
   * правку состава, и подставленная наугад единица дала бы отказ по версии —
   * тест прошёл бы мимо того, что проверяет.
   */
  async function currentVersion(id: string): Promise<number> {
    const row = await readRowAsServiceRole<{ version: number }>("quality_checklists", id);
    return Number(row?.version);
  }

  it("неоценённый пункт при удалении из шаблона исчезает совсем", async () => {
    // Пока на пункт никто не сослался, его удаление из свежего шаблона —
    // обычная правка, а не потеря истории.
    const created = await callSaveTree(coordinatorEditor.id, {
      p_checklist_id: null,
      p_payload: treePayload(`${marker} С лишним пунктом`, editorProjects[2], {
        groups: [
          {
            id: null,
            title: "Блок",
            counts_in_total: true,
            sort_order: 1,
            items: [
              { id: null, title: "Останется", scale: "0-1-2", weight: 1, allow_na: true, is_critical: false, sort_order: 1 },
              { id: null, title: "Уйдёт", scale: "0-1-2", weight: 1, allow_na: true, is_critical: false, sort_order: 2 },
            ],
          },
        ],
      }),
    });
    expect(created.ok, await created.clone().text()).toBe(true);
    const { id } = (await created.json()) as { id: string };

    const before = await readTree(id);
    expect(before.items).toHaveLength(2);
    const keep = before.items.find((item) => item.title === "Останется");
    const drop = before.items.find((item) => item.title === "Уйдёт");
    expect(keep).toBeDefined();
    expect(drop).toBeDefined();

    const response = await callSaveTree(coordinatorEditor.id, {
      p_checklist_id: id,
      p_expected_version: await currentVersion(id),
      p_payload: treePayload(`${marker} С лишним пунктом`, editorProjects[2], {
        groups: [
          {
            // Идентификаторы блока и пункта сохраняются. Без них строки
            // пересоздались бы, а прежние ушли бы в архив — ровно та тихая
            // потеря, ради которой правки над черновиком вынесены в чистый
            // модуль с тестами.
            id: before.groups[0].id,
            title: "Блок",
            counts_in_total: true,
            sort_order: 1,
            items: [
              { id: keep?.id, title: "Останется", scale: "0-1-2", weight: 1, allow_na: true, is_critical: false, sort_order: 1 },
            ],
          },
        ],
      }),
    });
    expect(response.ok, await response.clone().text()).toBe(true);

    const after = await readTree(id);
    expect(after.items).toHaveLength(1);
    expect(after.items[0].id).toBe(keep?.id);
    expect(await readRowAsServiceRole("quality_checklist_items", drop!.id)).toBeUndefined();
  });

  it("оценённый пункт при удалении из шаблона архивируется, а не пропадает", async () => {
    // Удалить его значило бы потерять выставленную оценку. Это главное
    // правило редактора: прошлые проверки читаются тем составом, каким их
    // заполняли.
    const created = await callSaveTree(coordinatorEditor.id, {
      p_checklist_id: null,
      p_payload: treePayload(`${marker} С оценённым пунктом`, editorProjects[3], {
        groups: [
          {
            id: null,
            title: "Блок",
            counts_in_total: true,
            sort_order: 1,
            items: [
              { id: null, title: "Останется", scale: "0-1-2", weight: 1, allow_na: true, is_critical: false, sort_order: 1 },
              { id: null, title: "Оценённый", scale: "0-1-2", weight: 1, allow_na: true, is_critical: false, sort_order: 2 },
            ],
          },
        ],
      }),
    });
    expect(created.ok, await created.clone().text()).toBe(true);
    const { id } = (await created.json()) as { id: string };

    const before = await readTree(id);
    const keep = before.items.find((item) => item.title === "Останется");
    const scored = before.items.find((item) => item.title === "Оценённый");
    expect(scored).toBeDefined();

    // Проверка по этому шаблону — она и делает пункт неудаляемым.
    const review = await callSave(coordinatorEditor.id, {
      p_review_id: null,
      p_payload: {
        checklist_id: id,
        crm_lead_id: 555070,
        project: editorProjects[3],
        employee_name: `${marker} Оценённый сотрудник`,
        status: "completed",
        scores: [
          { item_id: keep?.id, value: 2, is_na: false },
          { item_id: scored?.id, value: 1, is_na: false },
        ],
      },
    });
    expect(review.ok, await review.clone().text()).toBe(true);

    const response = await callSaveTree(coordinatorEditor.id, {
      p_checklist_id: id,
      p_expected_version: await currentVersion(id),
      p_payload: treePayload(`${marker} С оценённым пунктом`, editorProjects[3], {
        groups: [
          {
            id: before.groups[0].id,
            title: "Блок",
            counts_in_total: true,
            sort_order: 1,
            items: [
              { id: keep?.id, title: "Останется", scale: "0-1-2", weight: 1, allow_na: true, is_critical: false, sort_order: 1 },
            ],
          },
        ],
      }),
    });
    expect(response.ok, await response.clone().text()).toBe(true);

    const survived = await readRowAsServiceRole<{ archived_at: string | null }>(
      "quality_checklist_items",
      scored!.id,
    );
    expect(survived).toBeDefined();
    expect(survived?.archived_at).not.toBeNull();
  });

  it("шаблон без названия, с неизвестной шкалой и с нулевым весом не сохраняется", async () => {
    const noTitle = await callSaveTree(coordinatorEditor.id, {
      p_checklist_id: null,
      p_payload: treePayload("   ", editorProjects[4]),
    });
    expect(noTitle.ok).toBe(false);

    const badScale = await callSaveTree(coordinatorEditor.id, {
      p_checklist_id: null,
      p_payload: treePayload(`${marker} Шкала`, editorProjects[4], {
        groups: [
          {
            id: null,
            title: "Блок",
            counts_in_total: true,
            sort_order: 1,
            items: [{ id: null, title: "П", scale: "0-5", weight: 1, allow_na: true, is_critical: false, sort_order: 1 }],
          },
        ],
      }),
    });
    expect(badScale.ok).toBe(false);

    const badWeight = await callSaveTree(coordinatorEditor.id, {
      p_checklist_id: null,
      p_payload: treePayload(`${marker} Вес`, editorProjects[4], {
        groups: [
          {
            id: null,
            title: "Блок",
            counts_in_total: true,
            sort_order: 1,
            items: [{ id: null, title: "П", scale: "0-2", weight: 0, allow_na: true, is_critical: false, sort_order: 1 }],
          },
        ],
      }),
    });
    expect(badWeight.ok).toBe(false);
  });

  it("второй действующий шаблон на ту же пару «вид + проект» не заводится", async () => {
    // Ограничение стоит с самого начала (частичный уникальный индекс), но до
    // редактора нарушить его было неоткуда — шаблоны заводились миграциями.
    // Проверяем и то, что отказ приходит с читаемым текстом, а не сырым
    // сообщением про duplicate key: это рядовая ошибка пользователя.
    const first = await callSaveTree(coordinatorEditor.id, {
      p_checklist_id: null,
      p_payload: treePayload(`${marker} Первый`, editorProjects[4]),
    });
    expect(first.ok, await first.clone().text()).toBe(true);

    const second = await callSaveTree(coordinatorEditor.id, {
      p_checklist_id: null,
      p_payload: treePayload(`${marker} Второй`, editorProjects[4]),
    });
    expect(second.ok).toBe(false);
    const body = (await second.json()) as { message?: string };
    expect(body.message).toContain("уже есть действующий шаблон");

    // Правка самого шаблона на месте под запрет не попадает — иначе
    // отредактировать существующий было бы нельзя вовсе.
    const { id, version } = (await first.json()) as { id: string; version: number };
    const edit = await callSaveTree(coordinatorEditor.id, {
      p_checklist_id: id,
      p_expected_version: version,
      p_payload: treePayload(`${marker} Первый (правка)`, editorProjects[4]),
    });
    expect(edit.ok, await edit.clone().text()).toBe(true);
  });

  it("два блока можно поменять названиями местами", async () => {
    // Обычное действие редактора, которое было невозможно: названия блоков
    // уникальны внутри шаблона, и на полпути обмена оба блока называются
    // одинаково. Немедленная проверка уникальности рубила это с сообщением
    // «duplicate key value violates unique constraint», не говорящим
    // пользователю ничего. Ограничение сделано отложенным — проверяется
    // итоговое состояние.
    const created = await callSaveTree(coordinatorEditor.id, {
      p_checklist_id: null,
      p_payload: treePayload(`${marker} Обмен`, editorProjects[5], {
        groups: [
          {
            id: null,
            title: "Первый",
            counts_in_total: true,
            sort_order: 1,
            items: [{ id: null, title: "П1", scale: "0-1-2", weight: 1, allow_na: true, is_critical: false, sort_order: 1 }],
          },
          {
            id: null,
            title: "Второй",
            counts_in_total: true,
            sort_order: 2,
            items: [{ id: null, title: "П2", scale: "0-1-2", weight: 1, allow_na: true, is_critical: false, sort_order: 1 }],
          },
        ],
      }),
    });
    expect(created.ok, await created.clone().text()).toBe(true);
    const { id } = (await created.json()) as { id: string };

    const before = await readTree(id);
    const first = before.groups.find((g) => g.title === "Первый");
    const second = before.groups.find((g) => g.title === "Второй");
    expect(first).toBeDefined();
    expect(second).toBeDefined();

    const swapped = await callSaveTree(coordinatorEditor.id, {
      p_checklist_id: id,
      p_expected_version: await currentVersion(id),
      p_payload: treePayload(`${marker} Обмен`, editorProjects[5], {
        groups: [
          {
            id: first?.id,
            title: "Второй",
            counts_in_total: true,
            sort_order: 1,
            items: before.items
              .filter((i) => i.group_id === first?.id)
              .map((i, index) => ({
                id: i.id,
                title: i.title,
                scale: "0-1-2",
                weight: 1,
                allow_na: true,
                is_critical: false,
                sort_order: index + 1,
              })),
          },
          {
            id: second?.id,
            title: "Первый",
            counts_in_total: true,
            sort_order: 2,
            items: before.items
              .filter((i) => i.group_id === second?.id)
              .map((i, index) => ({
                id: i.id,
                title: i.title,
                scale: "0-1-2",
                weight: 1,
                allow_na: true,
                is_critical: false,
                sort_order: index + 1,
              })),
          },
        ],
      }),
    });
    expect(swapped.ok, await swapped.clone().text()).toBe(true);

    const after = await readTree(id);
    expect(after.groups.find((g) => g.id === first?.id)?.title).toBe("Второй");
    expect(after.groups.find((g) => g.id === second?.id)?.title).toBe("Первый");
  });

  it("вид проверки ограничен известными значениями", async () => {
    const response = await callSaveTree(coordinatorEditor.id, {
      p_checklist_id: null,
      p_payload: treePayload(`${marker} Вид`, editorProjects[4], { kind: "выдуманный" }),
    });

    expect(response.ok).toBe(false);
  });

  it("ОРП: сервер считает дробные баллы и исходные метрики, защищает версию и проект", async () => {
    const sourceSpec = {
      sourceUrl: "", sheet: "", sourceProject: projectA, hiddenTest: false, totalFormula: "",
      headers: [], legend: [], blockMax: [100],
      metrics: [{ label: "Исходный показатель", kind: "block", formula: "", rule: { divisor: 2, terms: [{fromRow:2,toRow:2,answer:"Частично",points:1}] } }],
    };
    const first = { id: null as string | null, title: "Критерий А", scale: "0-1-2", weight: 40, allow_na: false, is_critical: false,
      source_rule: { row: 2, number: 1, criteria: "Критерий", pointsLabel: "Да", yesPoints: 40, partialPoints: 12.5, allowed: ["Да","Нет","Частично"] } };
    const second = { id: null as string | null, title: "Критерий Б", scale: "0-2", weight: 60, allow_na: false, is_critical: false,
      source_rule: { row: 3, number: 2, criteria: "Критерий", pointsLabel: "Да", yesPoints: 60, partialPoints: 0, allowed: ["Да","Нет"] } };
    const templatePayload = { title: `${marker} ОРП`, project: projectA, department: "coordinator", kind: "call", source_spec: sourceSpec,
      groups: [{id:null as string|null,title:"Блок",counts_in_total:true,items:[first,second]}] };
    const created = await callSaveTree(coordinatorEditor.id, {p_checklist_id:null,p_payload:templatePayload});
    expect(created.ok, await created.clone().text()).toBe(true);
    const {id,version} = (await created.json()) as {id:string;version:number};
    const tree = await readTree(id);
    const a=tree.items.find(i=>i.title==="Критерий А")!;
    const b=tree.items.find(i=>i.title==="Критерий Б")!;
    expect(a).toBeDefined();
    expect(b).toBeDefined();
    const scores=[{item_id:a.id,value:1,is_na:false},{item_id:b.id,value:2,is_na:false}];
    const payload={checklist_id:id,checklist_version:version,project:projectA,city:"Москва",review_number:`${marker}-1`,
      employee_name:`${marker} ОРП`,reviewer_name:"Проверяющий",status:"completed",
      manager_details:{evidence:"https://example.com/evidence",strengths:"",weaknesses:"",conclusion:""},scores};
    const bad=await callSave(coordinatorEditor.id,{p_review_id:null,p_payload:{...payload,scores:[scores[0],{...scores[1],value:1}]}});
    expect(bad.ok).toBe(false);
    const missing=await callSave(coordinatorEditor.id,{p_review_id:null,p_payload:{...payload,checklist_version:undefined}});
    expect(missing.ok).toBe(false);
    const noEvidence=await callSave(coordinatorEditor.id,{p_review_id:null,p_payload:{...payload,manager_details:{evidence:""}}});
    expect(noEvidence.ok).toBe(false);
    const denied=await callSave(coordinatorEditor.id,{p_review_id:null,p_payload:{...payload,project:projectB}});
    expect(denied.status).toBe(403);
    const saved=await callSave(coordinatorEditor.id,{p_review_id:null,p_payload:payload});
    expect(saved.ok,await saved.clone().text()).toBe(true);
    const result=(await saved.json()) as {id:string;version:number;total_score:number;group_scores:Record<string,number>};
    expect(result.total_score).toBe(72.5);
    expect(result.group_scores[tree.groups[0].id]).toBe(72.5);
    const stored=await readRowAsServiceRole<{department:string;review_number:string;crm_lead_id:number|null;manager_details:{metrics:{value:number}[]}}>("quality_reviews",result.id);
    expect(stored?.department).toBe("coordinator");
    expect(stored?.crm_lead_id).toBeNull();
    expect(stored?.review_number).toBe(payload.review_number);
    expect(stored?.manager_details.metrics[0].value).toBe(50);
    const changed=await callSaveTree(coordinatorEditor.id,{p_checklist_id:id,p_expected_version:await currentVersion(id),
      p_payload:{...templatePayload,groups:[{...templatePayload.groups[0],id:tree.groups[0].id,items:[
        {...first,id:a.id,weight:50,source_rule:{...first.source_rule,yesPoints:50,partialPoints:15}},
        {...second,id:b.id,weight:50,source_rule:{...second.source_rule,yesPoints:50}},
      ]}]}});
    expect(changed.ok,await changed.clone().text()).toBe(true);
    const nextVersion=await currentVersion(id);
    const stale=await callSave(coordinatorEditor.id,{p_review_id:result.id,p_expected_version:result.version,p_payload:{...payload,checklist_version:nextVersion}});
    expect(stale.ok).toBe(false);
    expect((await readRowAsServiceRole<{total_score:number}>("quality_reviews",result.id))?.total_score).toBe(72.5);
    const next=await callSave(coordinatorEditor.id,{p_review_id:null,p_payload:{...payload,review_number:`${marker}-2`,checklist_version:nextVersion}});
    expect(next.ok,await next.clone().text()).toBe(true);
    expect(((await next.json()) as {total_score:number}).total_score).toBe(65);
  });
});
