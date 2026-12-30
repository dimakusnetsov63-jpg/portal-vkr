export function parseCSV(text) {
  text = text.replace(/^﻿/, "");
  const first = text.split(/\r?\n/)[0];
  const cnt = (ch) => first.split(ch).length;
  const sep = [",", ";", "\t"].sort((a, b) => cnt(b) - cnt(a))[0];
  const rows = [];
  let row = [],
    f = "",
    q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          f += '"';
          i++;
        } else q = false;
      } else f += c;
    } else if (c === '"') q = true;
    else if (c === sep) {
      row.push(f);
      f = "";
    } else if (c === "\n") {
      row.push(f.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      f = "";
    } else f += c;
  }
  if (q) throw Error("Незакрытые кавычки CSV");
  if (f !== "" || row.length) {
    row.push(f.replace(/\r$/, ""));
    rows.push(row);
  }
  return rows.filter((r) => r.some((x) => x.trim() !== ""));
}
export const ops = [
  "Отбор",
  "Размещение",
  "Сортировка в короб",
  "Пересчет",
  "Упаковка",
];
export function build(files) {
  const days = Array.from({ length: 31 }, (_, i) =>
    String(i + 1).padStart(2, "0"),
  );
  const log = [["Файл", "Статус", "Строк", "Итого", "По день"]],
    latest = new Map(),
    people = new Map();
  const base = [["Дата", "ID", "ФИО", "Операция", "Объём", "В час", "WMS"]];
  const wide = [
    [
      "Месяц",
      "ID",
      "ФИО",
      "Операция",
      "Всего",
      "Часы",
      "Дни",
      "В час",
      "Товары",
      "Акты",
      "Вычерки",
      "% вычерков",
      ...days,
    ],
  ];
  const pay = [
    [
      "Месяц",
      "ID",
      "ФИО",
      "Дни",
      "Часы по этапам",
      ...ops,
      "Сдельно, сум",
      "Дней с 2+ этапами",
    ],
  ];
  for (const [file, time, table] of files.sort((a, b) => a[1] - b[1])) {
    const [h, ...rows] = table
      .filter((r) => r.some((x) => x.trim()))
      .map((r) => r.map((x) => x.trim()));
    if (!h || !h.includes("ID Сотрудника") || file.startsWith("="))
      throw Error("Формат " + file);
    const line = [file, "Пусто • пропущен", rows.length, 0, ""];
    log.push(line);
    if (!rows.length) continue;
    const m = rows[0][h.indexOf("Месяц")];
    const op = (
      h.includes("Этап")
        ? rows[0][h.indexOf("Этап")]
        : h.includes("Всего ячеек")
          ? "Отбор"
          : ""
    ).replace("ё", "е");
    const end = days.filter((d) => h.includes(d)).length;
    if (
      !ops.includes(op) ||
      !/^(0[1-9]|1[012])\.\d{4}$/.test(m) ||
      !end ||
      days.slice(0, end).some((d) => !h.includes(d) || !h.includes(d + " ср"))
    )
      throw Error("Проверьте период и этап " + file);
    if (end > new Date(+m.slice(3), +m.slice(0, 2), 0).getDate())
      throw Error("Неверная дата");
    line[4] = end;
    const key = m + op,
      prev = latest.get(key);
    if (prev && prev.end > end) {
      line[1] = "Короткий период";
      continue;
    }
    if (prev) prev.line[1] = "Заменён";
    latest.set(key, { h, rows, m, op, line, end });
  }
  for (const { h, rows, m, op, line } of latest.values()) {
    line[1] = "Принят";
    for (const row of rows) {
      const get = (k) => row[h.indexOf(k)] || "";
      const num = (k) => {
        const v = get(k).replace(",", ".");
        if (!v) return "";
        if (!Number.isFinite(+v) || +v < 0)
          throw Error("Проверьте " + k + " " + line[0]);
        return +v;
      };
      const id = get("ID Сотрудника"),
        name = get("Ф.И.О. Сотрудника"),
        dep = get("Направление WMS");
      if (
        !id ||
        !name ||
        [id, name, dep].some((x) => x.startsWith("=")) ||
        get("Месяц") !== m ||
        (h.includes("Этап") && get("Этап").replace("ё", "е") !== op)
      )
        throw Error("Проверьте строку " + line[0]);
      const key = m + "|" + id,
        p = people.get(key) || {
          name,
          id,
          m,
          d: new Map(),
          q: Array(5).fill(""),
          hours: 0,
        };
      const i = ops.indexOf(op),
        total = num(op === "Отбор" ? "Всего ячеек" : "Всего"),
        hours = num("Отработано часов");
      const values = days.map(num);
      if (
        p.name !== name ||
        p.q[i] !== "" ||
        hours === "" ||
        values.reduce((s, x) => s + Number(x), 0) !== total
      )
        throw Error("Дубль, ФИО или итог • " + id + " " + op);
      p.q[i] = total;
      p.hours += hours;
      line[3] += total;
      people.set(key, p);
      wide.push([
        m,
        id,
        name,
        op,
        total,
        hours,
        num("Рабочих дней"),
        num(op === "Отбор" ? "Среднее ячеек" : "Среднее"),
        num("Всего товаров"),
        num("Всего актов"),
        num("Вычерки"),
        get("% Вычерков").replace(/^=/, " "),
        ...values,
      ]);
      days.forEach((d, j) => {
        const avg = num(d + " ср");
        if (values[j] === "" && avg === "") return;
        p.d.set(d, (p.d.get(d) || 0) + 1);
        base.push([d + "." + m, id, name, op, values[j], avg, dep]);
      });
    }
  }
  if (!people.size) throw Error("Нет данных");
  if (new Set(wide.slice(1).map((r) => r[0])).size > 1)
    throw Error("Выберите один месяц");
  for (const p of people.values()) {
    pay.push([
      p.m,
      p.id,
      p.name,
      p.d.size,
      p.hours,
      ...p.q,
      "",
      [...p.d.values()].filter((x) => x > 1).length,
    ]);
  }
  return { Начисления: pay, Сверка: wide, База: base, Контроль: log };
}
export function price(row, rates) {
  let amount = 0;
  for (const [i, q] of row.slice(5, 10).entries()) {
    if (!q) continue;
    const rate = Number(rates[i]);
    if (!Number.isSafeInteger(Math.round(rate * 100)) || rate <= 0)
      return "Нет тарифа";
    amount += q * rate;
  }
  return amount;
}
