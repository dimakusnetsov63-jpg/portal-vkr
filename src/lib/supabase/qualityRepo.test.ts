import { afterEach, describe, expect, it, vi } from "vitest";
import { createClient } from "./client";
import { listCriterionAnswers, listQualityEmployeeHistory, listReviewSummary, listReviews, type QualityCriterionAnswer } from "./qualityRepo";

vi.mock("./client", () => ({ createClient: vi.fn() }));

afterEach(() => vi.resetAllMocks());

describe("quality period reads", () => {
  function setup() {
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      range: vi.fn().mockReturnThis(),
      abortSignal: vi.fn(),
    };
    vi.mocked(createClient).mockReturnValue({ from: vi.fn().mockReturnValue(query) } as unknown as ReturnType<typeof createClient>);
    return query;
  }

  it("uses only summary columns, keeps zero and null, and reads all pages", async () => {
    const query = setup();
    const first = Array.from({ length: 200 }, (_, id) => ({ id, total_score: 0 }));
    const last = { id: 200, total_score: null };
    query.abortSignal.mockResolvedValueOnce({ data: first, count: 201 })
      .mockResolvedValueOnce({ data: [last], count: 201 });
    const signal = new AbortController().signal;
    await expect(listReviewSummary({ department: "manager", status: "completed" }, signal))
      .resolves.toEqual([...first, last]);
    expect(query.eq).toHaveBeenCalledWith("department", "manager");
    expect(query.eq).toHaveBeenCalledWith("status", "completed");
    expect(query.is).toHaveBeenCalledWith("archived_at", null);
    expect(query.range.mock.calls).toEqual([[0, 199], [200, 399]]);
    expect(query.select.mock.calls[0][0].split(",").sort()).toEqual([
      "id", "version", "review_date", "project", "group_scores", "quality_employee_id",
      "employee_name", "city", "reviewer_name", "status", "total_score", "is_case", "has_critical",
    ].sort());
  });

  it("keeps pre-directory compatibility and does not fetch another page on cancellation", async () => {
    const query = setup();
    const request = new AbortController();
    query.abortSignal.mockResolvedValueOnce({ error: { code: "42703", message: "quality_employee_id" } })
      .mockImplementationOnce(() => {
        request.abort();
        return { data: [{ id: 1 }], count: 203 };
      });
    await expect(listReviewSummary({ department: "coordinator" }, request.signal))
      .rejects.toMatchObject({ name: "AbortError" });
    expect(query.select.mock.calls[1][0]).not.toContain("quality_employee_id");
    expect(query.range.mock.calls).toEqual([[0, 199], [0, 199]]);
  });

  it("passes the cancellation signal to the registry request", async () => {
    const query = setup();
    const signal = new AbortController().signal;
    query.abortSignal.mockResolvedValue({ data: [], count: 0 });
    await listReviews({ department: "recruiter" }, 25, 50, signal);
    expect(query.range).toHaveBeenCalledWith(50, 74);
    expect(query.abortSignal).toHaveBeenCalledWith(signal);
  });
});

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
