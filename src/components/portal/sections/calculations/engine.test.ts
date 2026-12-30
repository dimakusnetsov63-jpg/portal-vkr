import { expect, it } from "vitest";
import { build, price, parseCSV } from "./engine.mjs";
const file = (op: string) => [
  op,
  1,
  parseCSV(
    "ID Сотрудника;Ф.И.О. Сотрудника;Месяц;Этап;01;01 ср;Всего;Отработано часов\n001;Тест;12.2026;" +
      op +
      ";12;6;12;2",
  ),
];
it("deduplicates snapshots and counts distinct days", () => {
  const r = build([file("Размещение"), file("Размещение"), file("Упаковка")]);
  expect(r.База).toHaveLength(3);
  expect(r.Начисления[1][3]).toBe(1);
  expect(price(r.Начисления[1], [])).toBe("Нет тарифа");
  expect(price(r.Начисления[1], [1, 2, 1, 1, 3])).toBe(60);
});
it("rejects invalid input", () => expect(() => build([])).toThrow());
