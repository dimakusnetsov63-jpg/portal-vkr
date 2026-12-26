import ExcelJS from "exceljs";
import { expect, it } from "vitest";
import { checkLavkaFile } from "./checkLavkaFile";

function sample() {
  const b = new ExcelJS.Workbook();
  b.addWorksheet("Tracker").addRows([
    ["Задача", "Ключ", "Исполнитель", "Статус"],
    ["Москва | объект", "LPD-1", "", "Открыт"],
    ["Москва | объект", "LPD-1", "", "Открыт"],
    ["Москва | объект", "LPD-2", "", "Открыт"],
    ["Москва | объект", "LPD-3", "Иван", "Открыт"],
    ["Москва | объект", "LPD-4", "", "Закрыт"],
  ]);
  return b;
}
const check = (keys: string[], file = "МСК_24.12.xlsx") =>
  checkLavkaFile(sample(), file, "2026-12-24", "Москва", keys);
it("считает уникальные открытые LPD без исполнителя", () => {
  expect(check(["LPD-1", "LPD-2"])).toBe(2);
});
it("отклоняет одинаковый объём с подменой ключа", () => {
  expect(() => check(["LPD-1", "LPD-3"])).toThrow(/Нет на портале/);
});
it.each(["СПБ_24.12.xlsx", "МСК_25.12.xlsx", "Горящие_МСК_24.12.xlsx"])("отклоняет %s", file => {
  expect(() => check([], file)).toThrow(/полную выгрузку/);
});
