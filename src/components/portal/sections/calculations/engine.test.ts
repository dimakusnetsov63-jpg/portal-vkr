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
import { initial, report, tariff, type State } from "./payroll";
it("matches decimal rates and independently compares the manual payroll", () => {
  const s: State = {
    ...initial,
    month: "12.2026",
    rows: [
      ["14.12.2026", "1", "A", "Отбор", 391, 0, ""],
      ["14.12.2026", "1", "A", "Размещение", 58, 0, ""],
      ["14.12.2026", "1", "A", "Сортировка в короб", 766, 0, ""],
      ["16.12.2026", "1", "A", "Отбор", 10, 0, ""],
    ],
    manual: [{ name: "B", days: { "0:15": 27 }, amount: 17618.31 }],
  };
  const r = report(s);
  expect(r.total).toBe(336243.79);
  expect(r.check.map((row) => row[3])).toEqual([17618.31, -336243.79]);
  expect(report({ ...s, from: 16, to: 31 }).total).toBe(6525.3);
  expect(report({ ...s, rates: [] }).missing).toHaveLength(3);
  expect(tariff("652,53")).toBe(652.53);
  expect(tariff("652.533")).toBe(0);
});
