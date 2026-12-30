import { ops } from "./engine.mjs";
export const names: string[] = ops;
export const defaults = ["652.53", "118.21", "96.93", "", ""];
export type Entry = [
  string,
  string,
  string,
  string,
  number | string,
  number | string,
  string,
];
export type Manual = {
  name: string;
  amount: number;
  days: Record<string, number>;
};
export type State = {
  rows: Entry[];
  log: (string | number)[][];
  month: string;
  from: number;
  to: number;
  rates: string[];
  manual: Manual[];
  source: string;
  coverage: number[];
};
export const initial: State = {
  rows: [],
  log: [],
  month: "",
  from: 1,
  to: 15,
  rates: defaults,
  manual: [],
  source: "",
  coverage: [],
};
export const pad = (d: number) => String(d).padStart(2, "0");
export const amount = (v: number) =>
  Math.round((v + Number.EPSILON) * 100) / 100;
export const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
export const key = (n: string) => n.toUpperCase().trim().replace(/\s+/g, " ");
export function tariff(s = "") {
  const v = s.trim().replace(",", ".");
  return /^\d{1,8}(\.\d{1,2})?$/.test(v) && +v > 0 ? +v : 0;
}
export function report(s: State) {
  const byId = new Map<
    string,
    { name: string; id: string; days: Record<string, number> }
  >();
  const active = names.map(() => new Set<number>());
  for (const [date, id, name, op, q] of s.rows) {
    const d = Number(date.slice(0, 2)),
      i = names.indexOf(op);
    if (d < s.from || d > s.to || !q) continue;
    if (i < 0 || !Number.isSafeInteger(q)) throw Error("Проверьте объём WMS");
    const p = byId.get(id) ?? { name, id, days: {} as Record<string, number> };
    p.days[i + ":" + d] = Number(q);
    active[i].add(d);
    byId.set(id, p);
  }
  const groups = names.flatMap((name, i) =>
    active[i].size
      ? [
          {
            name,
            i,
            dates: [...active[i]].sort((a, b) => a - b),
            rate: tariff(s.rates[i]),
          },
        ]
      : [],
  );
  const people = [...byId.values()]
    .map((p) => {
      const qty = groups.map((g) =>
        sum(g.dates.map((d) => p.days[g.i + ":" + d] || 0)),
      );
      const pay = qty.map(
        (v, k) => (v * Math.round(groups[k].rate * 100)) / 100,
      );
      const net = amount(sum(pay));
      return { ...p, qty, pay, net, gross: net * 1.43 };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  const missing = groups.filter((g) => !g.rate).map((g) => g.name);
  const total = amount(sum(people.map((p) => p.net)));
  const label = pad(s.from) + "–" + pad(s.to) + "." + s.month;
  const check: (string | number)[][] = [];
  if (s.manual.length) {
    const persons = new Map<string, typeof people>();
    for (const p of people)
      persons.set(key(p.name), [...(persons.get(key(p.name)) || []), p]);
    const seen = new Set<string>();
    for (const a of s.manual) {
      const k = key(a.name),
        list = persons.get(k) || [],
        p = list[0];
      seen.add(k);
      const details: string[] = [];
      if (!p) details.push("Нет в WMS");
      if (list.length > 1) details.push("Совпадают ФИО у разных ID");
      for (const tag of new Set([
        ...Object.keys(a.days),
        ...Object.keys(p?.days || {}),
      ])) {
        const [i, d] = tag.split(":").map(Number),
          diff = (a.days[tag] || 0) - (p?.days[tag] || 0);
        if (diff)
          details.push(
            names[i] +
              " " +
              pad(d) +
              "." +
              s.month.slice(0, 2) +
              " " +
              (diff > 0 ? "+" : "") +
              diff,
          );
      }
      const net = amount(sum(list.map((x) => x.net)));
      if (amount(a.amount - net) && !details.length)
        details.push("Проверить тариф");
      check.push([
        a.name,
        a.amount,
        net,
        amount(a.amount - net),
        details.join(" · ") || "Совпадает",
      ]);
    }
    for (const p of people)
      if (!seen.has(key(p.name)))
        check.push([p.name, 0, p.net, -p.net, "Нет в Excel"]);
  }
  return { people, groups, missing, total, label, check };
}
export type Report = ReturnType<typeof report>;
