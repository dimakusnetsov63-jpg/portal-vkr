import { describe, it, expect } from "vitest";
import { key, pending, explain, type Course } from "./model";
const first = { target: "menu", text: "Меню" };
const course: Course = {
  id: "intro",
  title: "Портал",
  roles: [],
  version: 1,
  auto: true,
  enabled: true,
  steps: [first],
};
describe("Подбор шагов обучения", () => {
  it("при первом входе предлагает все шаги", () =>
    expect(pending(course)).toEqual([first]));
  for (const status of ["skip", "done"] as const) {
    it(
      "после " + status + " оставляет только новые и изменённые возможности",
      () => {
        const saved = {
          ...course,
          state: {
            status,
            index: 1,
            version: 1,
            skipped: 0,
            started: "",
            seconds: 10,
            percent: 100,
            seen: [key(first)],
            errors: [],
          },
        };
        expect(pending(saved)).toEqual([]);
        const change = { ...first, text: "Новое меню" };
        const extra = { ...first, target: "nav-settings" };
        expect(
          pending({ ...saved, version: 2, steps: [first, change, extra] }),
        ).toEqual([change, extra]);
      },
    );
  }
  it("учитывает страницу, права редактирования и практический ответ", () => {
    expect(
      new Set(
        [
          first,
          { ...first, page: "staff" as const },
          { ...first, edit: "staff" as const },
          { ...first, value: "ответ" },
        ].map(key),
      ).size,
    ).toBe(4);
  });
  it("объясняет поиск и предупреждает о риске удаления", () => {
    expect(explain("Поиск по проекту")).toContain("Введите");
    expect(explain("Удалить")).toContain("необратимым");
  });
});
