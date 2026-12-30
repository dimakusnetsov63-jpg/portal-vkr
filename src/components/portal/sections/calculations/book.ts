import type { Worksheet } from "exceljs";
import {
  type State,
  type Report,
  type Manual,
  key,
  names,
  amount,
  sum,
  pad,
  tariff,
} from "./payroll";
async function book() {
  const { default: { Workbook } } = await import("exceljs/dist/exceljs.min.js");
  return new Workbook();
}
export async function readManual(file: File, s: State) {
  if (file.size > 12000000) throw Error("Размер Excel больше 12 МБ");
  const wb = await book();
  await wb.xlsx.load(await file.arrayBuffer());
  const a = wb.getWorksheet("Расчет") || wb.getWorksheet("Расчёт");
  if (!a || !a.getCell("A4").text.includes("ФИО"))
    throw Error("Нужен лист Расчет по образцу");
  if (a.rowCount > 20000) throw Error("В Excel больше 20 000 строк");
  const cols = new Map<number, string>();
  let op = -1,
    net = 0;
  for (let j = 2; j <= Math.min(220, a.columnCount); j++) {
    const h = a.getCell(4, j).text.trim(),
      title = a.getCell(3, j).text.toLowerCase().replace("ё", "е");
    if (/итого\s+на руки/i.test(h)) {
      net = j;
      break;
    }
    if (!/^\d\d\.\d\d$/.test(h)) continue;
    const d = +h.slice(0, 2);
    if (d < s.from || d > s.to || h.slice(3) !== s.month.slice(0, 2))
      throw Error("Даты Excel за пределами периода");
    op = names.findIndex((n) => title.includes(n.split(" ")[0].toLowerCase()));
    if (op < 0) throw Error("Не определена операция " + title);
    cols.set(j, op + ":" + d);
  }
  if (!net || !cols.size) throw Error("Проверьте заголовки Excel");
  const out: Manual[] = [],
    seen = new Set<string>();
  for (let i = 5; i <= Math.min(a.rowCount, 20000); i++) {
    const name = a.getCell(i, 1).text.trim();
    if (/^итого/i.test(name)) break;
    if (!name) continue;
    if (seen.has(key(name))) throw Error("Дубль ФИО в Excel " + name);
    seen.add(key(name));
    const val = (j: number) => {
      const c = a.getCell(i, j),
        v = c.formula ? c.result : c.value;
      if ((v == null || v === "") && !c.formula && j !== net) return 0;
      if (typeof v !== "number" || !Number.isFinite(v))
        throw Error("Пересчитайте и сохраните Excel • " + c.address);
      return v;
    };
    const days: Record<string, number> = {};
    for (const [j, k] of cols) days[k] = val(j);
    out.push({ name, days, amount: amount(val(net)) });
  }
  if (!out.length) throw Error("Нет сотрудников");
  return out;
}
function style(a: Worksheet, n: number) {
  a.views = [{ state: "frozen", xSplit: 1, ySplit: n }];
  a.getColumn(1).width = 43;
  for (let i = 1; i <= a.columnCount; i++) {
    const col = a.getColumn(i);
    if (i > 1) col.width = 19;
    col.eachCell((c, row) => {
      c.alignment = { vertical: "middle", wrapText: true };
      if (
        row <= n ||
        (row === a.rowCount && a.getCell(row, 1).text === "ИТОГО")
      ) {
        c.font = { bold: true, color: { argb: "FFFFFFFF" } };
        c.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: row % 2 ? "FF135E60" : "FF183850" },
        };
      } else if (row % 2 === 0)
        c.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFEDF5F8" },
        };
    });
  }
  a.eachRow((r, i) => {
    r.height = i <= n ? 34 : 32;
  });
}
export async function exportBook(s: State, r: Report) {
  if (!r.people.length || r.missing.length)
    throw Error("Проверьте объёмы и тарифы");
  const wb = await book(),
    a = wb.addWorksheet("Расчет"),
    t = wb.addWorksheet("Тарифы"),
    b = wb.addWorksheet("Сверка");
  const fx = (formula: string, result: number) => ({ formula, result });
  t.addRow(["Операция", "Ед. изм.", "На руки, сум", "Без НДС", "С НДС"]);
  names.forEach((name, i) => {
    const v = tariff(s.rates[i]);
    t.addRow([
      name,
      ["Ячейка", "Товар", "Короб / заказ", "Ед.", "Ед."][i],
      v || null,
      v ? fx("C" + (i + 2) + "*$C$8", v * 1.43) : null,
      v ? fx("D" + (i + 2) + "*$C$9", v * 1.43 * 1.12) : null,
    ]);
  });
  t.getCell("A8").value = "Коэффициент без НДС";
  t.getCell("C8").value = 1.43;
  t.getCell("A9").value = "Коэффициент с НДС";
  t.getCell("C9").value = 1.12;
  t.getCell("A11").value = "Период";
  t.getCell("B11").value = r.label;
  const letter = (j: number) => a.getColumn(j).letter;
  function span(row: number, col: number, len: number, v: string) {
    if (len > 1) a.mergeCells(row, col, row, col + len - 1);
    a.getCell(row, col).value = v;
  }
  a.getCell("A1").value = "Uzum • " + r.label;
  a.getCell("A2").value = "Ставка за единицу, сум";
  a.getCell("A4").value = "ФИО сотрудника";
  let j = 2;
  const g = r.groups.map((x) => {
    const start = j;
    span(3, j, x.dates.length + 1, x.name);
    a.getCell(2, j).value = fx("'Тарифы'!C" + (x.i + 2), x.rate);
    for (const d of x.dates)
      a.getCell(4, j++).value = pad(d) + "." + s.month.slice(0, 2);
    a.getCell(4, j).value = "Итого " + x.name;
    return { ...x, start, end: j++ };
  });
  const first = j,
    n = g.length;
  for (const title of ["НА РУКИ", "БЕЗ НДС"]) {
    span(3, j, n + 1, title + " • сум");
    for (const x of g) a.getCell(4, j++).value = x.name;
    a.getCell(4, j++).value = "ИТОГО " + title;
  }
  a.getCell(4, j).value = "ID WMS";
  const totals = Array(j).fill(0);
  r.people.forEach((p, k) => {
    const row = 5 + k;
    a.getCell(row, 1).value = p.name;
    a.getCell(row, j).value = p.id;
    function put(col: number, v: number, f?: string) {
      a.getCell(row, col).value = f ? fx(f, v) : v;
      totals[col] += v;
    }
    g.forEach((x, i) => {
      x.dates.forEach((d, l) => put(x.start + l, p.days[x.i + ":" + d] || 0));
      put(
        x.end,
        p.qty[i],
        "SUM(" + letter(x.start) + row + ":" + letter(x.end - 1) + row + ")",
      );
      put(
        first + i,
        p.pay[i],
        "ROUND(" + letter(x.end) + row + "*$" + letter(x.start) + "$2,2)",
      );
      put(
        first + n + 1 + i,
        p.pay[i] * 1.43,
        letter(first + i) + row + "*'Тарифы'!$C$8",
      );
    });
    for (const col of [first, first + n + 1])
      put(
        col + n,
        col === first ? p.net : p.gross,
        "SUM(" + letter(col) + row + ":" + letter(col + n - 1) + row + ")",
      );
  });
  const last = r.people.length + 5;
  a.getCell(last, 1).value = "ИТОГО";
  for (let c = 2; c < j; c++) {
    a.getCell(last, c).value = fx(
      "SUM(" + letter(c) + "5:" + letter(c) + (last - 1) + ")",
      totals[c],
    );
    if (c >= first) a.getColumn(c).numFmt = "#,##0.00";
  }
  b.addRow([
    "ФИО • снимок при выгрузке",
    "Excel",
    "WMS",
    "Excel − WMS",
    "Разница объёмов",
  ]);
  for (const row of r.check) b.addRow(row);
  if (!r.check.length) b.addRow(["Excel для сверки не загружен"]);
  else
    b.addRow([
      "ИТОГО",
      ...[1, 2, 3].map((i) => amount(sum(r.check.map((x) => Number(x[i]))))),
    ]);
  b.addRow(["Источник", s.source]);
  b.addRow(["Контроль WMS"]);
  for (const row of s.log) b.addRow(row);
  style(a, 4);
  style(t, 1);
  style(b, 1);
  b.getColumn(5).width = 65;
  for (let k = 3; k <= 5; k++) t.getColumn(k).numFmt = "#,##0.00";
  a.pageSetup = {
    orientation: "landscape",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
  };
  const data = await wb.xlsx.writeBuffer();
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([data]));
  link.download = "Uzum_" + r.label + ".xlsx";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}
