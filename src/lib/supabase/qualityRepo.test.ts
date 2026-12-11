import { afterEach, describe, expect, it, vi } from "vitest";
import { createClient } from "./client";
import { listCriterionAnswers, listQualityEmployeeHistory, type QualityCriterionAnswer } from "./qualityRepo";

vi.mock("./client", () => ({ createClient: vi.fn() }));

afterEach(() => vi.resetAllMocks());

it("загружает только ФИО и проект из всех страниц активных проверок отдела", async () => {
  const first = Array.from({ length: 200 }, (_, index) => ({ employee_name: "Сотрудник " + index, project: "А" }));
  const last = { employee_name: "Сотрудник 200", project: "Б" };
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    range: vi.fn().mockReturnThis(),
    abortSignal: vi.fn()
      .mockResolvedValueOnce({ data: first, count: 201, error: null })
      .mockResolvedValueOnce({ data: [last], count: 201, error: null }),
  };
  vi.mocked(createClient).mockReturnValue({ from: vi.fn().mockReturnValue(query) } as unknown as ReturnType<typeof createClient>);
  const { signal } = new AbortController();

  await expect(listQualityEmployeeHistory("coordinator", signal)).resolves.toEqual([...first, last]);
  expect(query.select).toHaveBeenCalledWith("employee_name,project", { count: "exact" });
  expect(query.eq).toHaveBeenCalledWith("department", "coordinator");
  expect(query.is).toHaveBeenCalledWith("archived_at", null);
  expect(query.range.mock.calls).toEqual([[0, 199], [200, 399]]);
  expect(query.abortSignal).toHaveBeenCalledWith(signal);
});

describe("listCriterionAnswers", () => {
  it("загружает все страницы пакета и оставшиеся проверки без повторов", async () => {
    const answer = (id: number): QualityCriterionAnswer => ({
      review_id: "review-0",
      item_id: String(id),
      item_title: "Вопрос",
      group_id: "group-0",
      group_title: "Блок",
      value: 0,
    });
    const first = Array.from({ length: 500 }, (_, index) => answer(index));
    const second = answer(500);
    const last = { ...answer(0), review_id: "review-40" };
    const query = {
      select: vi.fn().mockReturnThis(),
      in: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      range: vi.fn().mockReturnThis(),
      abortSignal: vi.fn()
        .mockResolvedValueOnce({ data: first, count: 501, error: null })
        .mockResolvedValueOnce({ data: [second], count: 501, error: null })
        .mockResolvedValueOnce({ data: [last], count: 1, error: null }),
    };
    const from = vi.fn().mockReturnValue(query);
    vi.mocked(createClient).mockReturnValue({ from } as unknown as ReturnType<typeof createClient>);
    const ids = Array.from({ length: 41 }, (_, index) => "review-" + index);
    const signal = new AbortController().signal;

    await expect(listCriterionAnswers([...ids, ids[0]], signal)).resolves.toEqual([...first, second, last]);
    expect(from).toHaveBeenCalledTimes(3);
    expect(from).toHaveBeenCalledWith("quality_review_scores");
    expect(query.range.mock.calls).toEqual([[0, 499], [500, 999], [0, 499]]);
    expect(query.in.mock.calls.filter(([column]) => column === "review_id")).toEqual([
      ["review_id", ids.slice(0, 40)],
      ["review_id", ids.slice(0, 40)],
      ["review_id", [ids[40]]],
    ]);
    expect(query.eq).toHaveBeenCalledWith("is_na", false);
    expect(query.in).toHaveBeenCalledWith("value", [0, 1, 2]);
    expect(query.abortSignal).toHaveBeenCalledWith(signal);
  });

  it("не запрашивает ответы для пустой выборки", async () => {
    await expect(listCriterionAnswers([], new AbortController().signal)).resolves.toEqual([]);
    expect(createClient).not.toHaveBeenCalled();
  });
});
