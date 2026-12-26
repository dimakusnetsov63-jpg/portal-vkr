import type { Workbook } from "exceljs";
import { cellText } from "../imports/excel/cellValue";

export function checkLavkaFile(book: Workbook, name: string, day: string, city: string, stored: string[]) {
  const [, month, date] = day.split("-");
  const region = city === "Москва" ? "МСК" : "СПБ";
  if (name.toUpperCase() !== region + "_" + date + "." + month + ".XLSX" || book.worksheets.length !== 1)
    throw Error("Выберите полную выгрузку " + region + "_" + date + "." + month + ".xlsx за выбранный год.");
  const sheet = book.worksheets[0];
  const cols = new Map<string, number>();
  sheet.getRow(1).eachCell((cell, n) => {
    const label = cellText(cell.value);
    if (cols.has(label)) throw Error("Повтор заголовка в выгрузке.");
    cols.set(label, n);
  });
  const required = ["Ключ","Статус","Исполнитель","Задача"];
  if (!required.every(k => cols.has(k)) || sheet.actualRowCount < 2)
    throw Error("Нет строк или обязательных столбцов. Проверьте файл вручную.");
  const keys = new Set<string>();
  sheet.eachRow((row, i) => {
    if (i === 1) return;
    const [key, status, who, task] = required.map(k => cellText(row.getCell(cols.get(k)!).value));
    if (status.toLowerCase() !== "открыт" || who) return;
    if (!/^LPD-\d+$/i.test(key) || task.split("|")[0].trim() !== city)
      throw Error("Проверьте город и ключ в строке " + i);
    keys.add(key.toUpperCase());
  });
  const db = new Set(stored);
  const missing = [...keys].filter(k => !db.has(k)).length;
  const extra = [...db].filter(k => !keys.has(k)).length;
  if (missing || extra) throw Error("Нет на портале: " + missing + ". Нет в файле: " + extra + ".");
  return keys.size;
}
